<?php
declare(strict_types=1);
// Deliberately pinned to the explicitly approved disposable server and NEW DB.
require_once __DIR__ . '/../src/DecisionService.php';
require_once __DIR__ . '/../src/App.php';
$dsn = 'mysql:host=127.0.0.1;port=33317;charset=utf8mb4';
$db = new PDO($dsn, 'root', '', [PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC, PDO::ATTR_EMULATE_PREPARES=>false]);
$name = 'pilpress_revision_test';
$st=$db->prepare('SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME=?'); $st->execute([$name]);
if ($st->fetch()) { fwrite(STDERR,"Refused: test DB already exists; no writes performed.\n"); exit(2); }
$count=0;
function verify(bool $ok,string $label): void { global $count; if(!$ok){throw new RuntimeException($label);} $count++; echo "PASS {$label}\n"; }
function expectConflict(callable $fn): void { try {$fn();} catch(Gdss\ApiError $e){verify($e->httpStatus===409,'expected 409');return;} throw new RuntimeException('Expected conflict'); }
$root=dirname(__DIR__,2);
foreach (['schema.sql','seed.sql'] as $file) {
    $sql=file_get_contents(__DIR__.'/../database/'.$file);
    $sql=str_replace('`gdss_pemilihan_presiden`','`'.$name.'`',$sql);
    $db->exec($sql);
}
verify((int)$db->query('SELECT COUNT(*) FROM candidates WHERE session_id=1 AND is_finalized=1')->fetchColumn()===3,'actual shipped schema+seed bound/final candidates');
verify((int)$db->query('SELECT COUNT(*) FROM criteria WHERE session_id=1 AND is_finalized=1')->fetchColumn()===4,'actual shipped schema+seed bound/final criteria');
// Reconstruct pre-revision schema on this fresh owned target, preserving rows.
$db->exec('DROP TABLE borda_snapshots');
$db->exec('ALTER TABLE criteria DROP INDEX uq_criteria_session_code, ADD UNIQUE KEY code(code)');
$db->exec('ALTER TABLE final_decisions DROP COLUMN decision_method, MODIFY round_id INT NOT NULL');
$db->exec("INSERT INTO voting_rounds(session_id,round_number,status,opened_by) VALUES(1,1,'completed',1);
 INSERT INTO votes(session_id,round_id,user_id,candidate_id) VALUES(1,1,1,1),(1,1,2,1),(1,1,3,2);
 INSERT INTO session_voters(session_id,user_id) VALUES(1,1),(1,2),(1,3);
 INSERT INTO final_decisions(session_id,round_id,candidate_id,approved_by,reason,total_votes,percentage) VALUES(1,1,1,1,'Legacy historical decision',2,66.67);
 UPDATE decision_sessions SET status='ratified',current_round=1 WHERE id=1");
$before=$db->query('SELECT * FROM votes ORDER BY id')->fetchAll();
putenv('PILPRESS_MIGRATION_DSN='.$dsn.';dbname='.$name); putenv('PILPRESS_MIGRATION_USER=root'); putenv('PILPRESS_MIGRATION_PASSWORD=');
$cmd=escapeshellarg(PHP_BINARY).' '.escapeshellarg(__DIR__.'/../tools/migrate_borda.php').' --database='.$name.' --apply';
for($i=0;$i<2;$i++){passthru($cmd,$exit);verify($exit===0,'migration '.($i===0?'upgrade':'safe rerun'));}
verify($before===$db->query('SELECT * FROM votes ORDER BY id')->fetchAll(),'historical votes preserved across migration and rerun');
$app=new Gdss\App($db);$chair=$db->query('SELECT * FROM users WHERE id=1')->fetch();
verify($app->getFinalDecision(1)['decision_method']==='legacy_vote','legacy decision remains readable');
verify($app->getElection($chair,1)['borda_result']===null,'legacy history does not synthesize Borda');
$new=$app->createElectionCycle($chair,'MariaDB Borda simulation');$sid=(int)$new['session_id'];
$c1=$app->createCriterion($chair,['name'=>'Benefit','weight'=>60,'type'=>'benefit'],null,$sid);
$c2=$app->createCriterion($chair,['name'=>'Cost','weight'=>40,'type'=>'cost'],null,$sid);
verify($c1['code']==='C1' && $c2['code']==='C2','codes restart per session on MariaDB unique constraint');
$app->finalizeCriteria($chair,null,$sid);
$a=$app->createCandidate($chair,['name'=>'One','vision'=>'Vision','mission'=>'Mission','work_program'=>'Program'],null,$sid);
$b=$app->createCandidate($chair,['name'=>'Two','vision'=>'Vision','mission'=>'Mission','work_program'=>'Program'],null,$sid);
$app->verifyCandidate($chair,(int)$a['id'],null,$sid); $app->verifyCandidate($chair,(int)$b['id'],null,$sid);$app->finalizeCandidates($chair,null,$sid);
foreach([1,2,3] as $uid){
 $user=$db->query('SELECT * FROM users WHERE id='.$uid)->fetch();
 $items=[];foreach([[$a['id'],$c1['id'],5],[$a['id'],$c2['id'],1],[$b['id'],$c1['id'],1],[$b['id'],$c2['id'],5]] as [$cid,$crid,$score]){$items[]=['candidate_id'=>$cid,'criterion_id'=>$crid,'score'=>$score];}
 $app->saveAssessmentsMe($user,$items,$sid);$app->finalizeAssessmentsMe($user,$sid);
}
verify($app->getAssessmentsStatus($sid)['completed_panelists']===3,'three complete panelists, not matrix cells');
expectConflict(fn()=>$app->getBorda($sid));
$snapshot=$app->calculateBorda($chair,$sid);
verify($snapshot===(new Gdss\App($db))->getBorda($sid),'MariaDB persisted snapshot refresh');
expectConflict(fn()=>$app->calculateBorda($chair,$sid));
$decision=$app->approveDecision($chair,'Direct Borda leader',$sid);
verify((int)$decision['candidate_id']===(int)$a['id'] && $decision['round_id']===null,'MariaDB direct Borda decision without fake round/votes');
verify($before===$db->query('SELECT * FROM votes ORDER BY id')->fetchAll(),'new workflow preserved old votes');
verify($app->getElection($chair,$sid)['borda_result']===$snapshot,'MariaDB history stored Borda');
echo "MariaDB revision assertions: {$count} passed, 0 failed; target 127.0.0.1:33317/{$name}\n";
