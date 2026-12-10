"""Real HTTP regression against a test-owned SQLite copy, never default DB."""
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.request

ROOT = Path(__file__).resolve().parents[2]
PHP = shutil.which('php') or 'C:/xampp/php/php.exe'
passed = 0

def check(condition, message):
    global passed
    if not condition:
        raise AssertionError(message)
    passed += 1
    print('PASS ' + message)

scratch = os.environ.get('TMPDIR') or str(Path.home() / 'AppData/Local/hermes/cache/scratch')
with tempfile.TemporaryDirectory(prefix='pilpress-http-', dir=scratch) as folder:
    folder = Path(folder)
    dbfile = folder / 'revision-test.sqlite'
    fixture = (ROOT / 'backend/tests/revision_fixture.php').as_posix()
    code = "require " + json.dumps(fixture) + "; $db=createTestDb(); $db->exec('UPDATE assessment_status SET is_finalized=1'); $db->exec(\"VACUUM INTO '\" . $argv[1] . \"'\");"
    subprocess.run([PHP, '-r', code, dbfile.as_posix()], check=True, cwd=ROOT)
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    env = dict(os.environ, DB_DSN='sqlite:' + dbfile.as_posix(), DB_USER='', DB_PASSWORD='', APP_KEY='isolated-test-key-not-a-production-secret-123456789')
    log = (folder / 'server.log').open('w+')
    server = subprocess.Popen([PHP, '-S', f'127.0.0.1:{port}', '-t', str(ROOT / 'backend/public'), str(ROOT / 'backend/public/index.php')], env=env, cwd=ROOT, stdout=log, stderr=log)
    def request(method, path, body=None, token=None):
        headers = {'Content-Type':'application/json'}
        if token:
            headers['Authorization'] = 'Bearer ' + token
        req = urllib.request.Request(f'http://127.0.0.1:{port}/api' + path, data=json.dumps(body).encode() if body is not None else None, headers=headers, method=method)
        try:
            res = urllib.request.urlopen(req, timeout=5)
        except urllib.error.HTTPError as error:
            res = error
        return res.status, json.load(res)
    try:
        for _ in range(50):
            try:
                request('GET','/auth/me')
                break
            except OSError:
                time.sleep(.1)
        status, data = request('POST','/auth/login', {'username':'dm1','password':'password123'})
        check(status == 200, 'chair login')
        chair = data['data']['token']
        status, data = request('POST','/auth/login', {'username':'dm2','password':'password123'})
        check(status == 200, 'member login')
        member = data['data']['token']
        check(request('GET','/results/borda',token=chair)[0] == 409,'GET before explicit calculation is 409')
        check(request('POST','/results/borda/calculate',{},member)[0] == 403,'member cannot calculate')
        check(request('POST','/results/borda/calculate',{})[0] == 401,'anonymous cannot calculate')
        status, result = request('POST','/results/borda/calculate',{},chair)
        check(status == 201,'chair calculates persisted Borda')
        snapshot = result['data']
        check([r['borda_points'] for r in snapshot['rankings']] == [8,6,4],'unchanged Borda formula')
        check(request('GET','/results/borda',token=member)[1]['data'] == snapshot,'GET reads exact stored snapshot')
        check(request('POST','/results/borda/calculate',{},chair)[0] == 409,'duplicate calculation blocked')
        for route in ['/voting/open','/voting/vote','/voting/next-round','/rounds','/votes']:
            check(request('POST',route,{'candidate_id':2},chair)[0] == 409,'manual mutation blocked '+route)
        check(request('POST','/decisions/approve',{'reason':'Stored Borda leader'},member)[0] == 403,'member ratification forbidden')
        status, decision = request('POST','/decisions/approve',{'reason':'Stored Borda leader'},chair)
        check(status == 201 and decision['data']['candidate_id'] == snapshot['rankings'][0]['candidate_id'],'direct Borda ratification')
        check(request('GET','/decisions/final',token=member)[1]['data']['decision_method'] == 'borda','decision survives readback')
        status, detail = request('GET','/elections/1',token=chair)
        check(status == 200 and all(key in detail['data'] for key in ['criteria','candidates','assessment_status','assessments','topsis_results','borda_result','audit_logs']), 'exact historical detail contract')
        check(detail['data']['borda_result'] == snapshot,'history reads stored Borda')
        check(request('POST','/elections',{'title':'Next simulation'},chair)[0] == 201,'new simulation after ratification')
        check(request('GET','/results/borda',token=chair)[0] == 409,'new session has no implicit Borda')
        check(request('GET','/elections/1',token=chair)[1]['data']['borda_result'] == snapshot,'old stored snapshot remains session-bound')
        print(f'HTTP revision assertions: {passed} passed, 0 failed (isolated SQLite)')
    finally:
        server.terminate()
        server.wait(timeout=10)
        log.close()
