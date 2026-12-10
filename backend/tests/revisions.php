<?php
declare(strict_types=1);
require __DIR__ . '/revision_fixture.php';
function actorRow(PDO $db, int $id = 1): array { return $db->query('SELECT * FROM users WHERE id = ' . $id)->fetch(); }
function finalizedDb(): PDO {
    $db = createTestDb();
    $db->exec('UPDATE assessment_status SET is_finalized = 1');
    return $db;
}
function rejected(int $code, callable $fn): void {
    try { $fn(); } catch (Gdss\ApiError $e) { assertEquals($code, $e->httpStatus); return; }
    throw new RuntimeException('Expected HTTP ' . $code);
}
it('Borda requires explicit chair calculation and persists across App refresh', function () {
    $db = finalizedDb(); $app = new Gdss\App($db);
    rejected(409, fn() => $app->getBorda());
    rejected(403, fn() => $app->calculateBorda(actorRow($db, 2)));
    $stored = $app->calculateBorda(actorRow($db));
    assertEquals(1, $stored['session_id']);
    assertEquals(1, (int)$db->query('SELECT COUNT(*) FROM borda_snapshots')->fetchColumn());
    assertEquals($stored, (new Gdss\App($db))->getBorda());
    rejected(409, fn() => $app->calculateBorda(actorRow($db)));
});
it('Chair ratifies stored Borda leader directly without voting and member is forbidden', function () {
    $db = finalizedDb(); $app = new Gdss\App($db); $chair = actorRow($db);
    rejected(409, fn() => $app->approveDecision($chair, 'Borda'));
    $borda = $app->calculateBorda($chair);
    rejected(403, fn() => $app->approveDecision(actorRow($db, 2), 'Borda'));
    $decision = $app->approveDecision($chair, 'Hasil TOPSIS-Borda');
    assertEquals($borda['winner']['candidate_id'], (int)$decision['candidate_id']);
    assertEquals('borda', $app->getFinalDecision()['decision_method']);
    assertEquals(null, $app->getFinalDecision()['round_id']);
    assertEquals(0, (int)$db->query('SELECT COUNT(*) FROM votes')->fetchColumn());
    assertEquals('ratified', $db->query('SELECT status FROM decision_sessions')->fetchColumn());
    rejected(409, fn() => $app->approveDecision($chair, 'Again'));
});
it('Tied Borda requires explicit chair choice and documented rationale', function () {
    $db = finalizedDb(); $db->exec('UPDATE assessments SET score = 3');
    $app = new Gdss\App($db); $borda = $app->calculateBorda(actorRow($db));
    assertTrue($borda['is_tie']); assertEquals(null, $borda['winner']);
    assertTrue($borda['can_ratify']); assertTrue($borda['requires_tie_break']);
    rejected(422, fn() => $app->approveDecision(actorRow($db), 'No arbitrary winner'));
    rejected(422, fn() => $app->approveDecision(actorRow($db), 'Alasan seleksi seri yang jelas', null, 999));
    assertEquals(0, (int)$db->query('SELECT COUNT(*) FROM final_decisions')->fetchColumn());
    $decision = $app->approveDecision(actorRow($db), 'Panel memilih kandidat seri ini berdasarkan rekam jejak program', null, (int)$borda['rankings'][0]['candidate_id']);
    assertEquals((int)$borda['rankings'][0]['candidate_id'], (int)$decision['candidate_id']);
    assertEquals(0, (int)$db->query('SELECT COUNT(*) FROM votes')->fetchColumn());
});
it('Manual voting mutations are disabled without removing historical votes', function () {
    $db = finalizedDb(); $app = new Gdss\App($db); $u = actorRow($db);
    $db->exec("INSERT INTO voting_rounds(session_id, round_number, status, opened_by) VALUES(1,1,'completed',1);
        INSERT INTO votes(session_id,round_id,user_id,candidate_id) VALUES(1,1,1,1)");
    rejected(409, fn() => $app->openVoting($u));
    rejected(409, fn() => $app->vote($u, 2));
    rejected(409, fn() => $app->nextRoundVoting($u));
    assertEquals(1, (int)$db->query('SELECT COUNT(*) FROM votes')->fetchColumn());
});
it('Session-local criterion numbering and sequential candidate numbers preserve PKs', function () {
    $db = finalizedDb(); $app = new Gdss\App($db); $u = actorRow($db);
    $db->exec("UPDATE decision_sessions SET status='ratified'");
    $sid = $app->createElectionCycle($u, 'Second')['session_id'];
    $criterion = $app->createCriterion($u, ['name'=>'Local criterion','weight'=>100], null, $sid);
    assertEquals('C1', $criterion['code']);
    $db->exec("INSERT INTO candidates(id,session_id,name,is_finalized) VALUES(40,2,'Later A',1),(90,2,'Later B',1)");
    $rows = $app->listCandidates($u, $sid);
    assertEquals([1,2], array_column($rows, 'candidate_number'));
    assertEquals([40,90], array_column($rows, 'id'));
    assertEquals(2, $app->getCandidate(90,$u,$sid)['candidate_number']);
});
it('Completeness counts users, validates full matrices and ignores public voters', function () {
    $db = createTestDb(); $app = new Gdss\App($db);
    assertEquals(0, $app->getAssessmentsStatus()['completed_panelists']);
    $db->exec('UPDATE assessment_status SET is_finalized=1 WHERE user_id=1');
    assertEquals(1, $app->getAssessmentsStatus()['completed_panelists']);
    assertEquals(3, $app->getAssessmentsStatus()['total_panelists']);
    $db->exec('UPDATE assessment_status SET is_finalized=1; DELETE FROM assessments WHERE user_id=2 AND candidate_id=1 AND criterion_id=1');
    assertEquals(2, $app->getAssessmentsStatus()['completed_panelists']);
    rejected(409, fn() => $app->calculateBorda(actorRow($db)));
});
it('Historical simulation detail is session-bound, read-only and respects voter/audit roles', function () {
    $db = finalizedDb(); $app = new Gdss\App($db); $chair = actorRow($db);
    $stored = $app->calculateBorda($chair); $app->approveDecision($chair, 'Borda');
    $app->createElectionCycle($chair, 'New empty session');
    $before = $db->query('SELECT COUNT(*) FROM audit_logs')->fetchColumn();
    $detail = $app->getElection($chair, 1);
    assertEquals(4, count($detail['criteria'])); assertEquals(3, count($detail['candidates']));
    assertEquals(3, count($detail['assessments'])); assertEquals(3, count($detail['topsis_results']));
    assertEquals($stored, $detail['borda_result']); assertTrue(count($detail['audit_logs']) > 0);
    assertEquals($before, $db->query('SELECT COUNT(*) FROM audit_logs')->fetchColumn());
    $member = $app->getElection(actorRow($db,2),1); assertEquals(null,$member['audit_logs']);
    $db->exec("INSERT INTO users(id,username,name,role,password_hash) VALUES(4,'public','Public','voter','x')");
    $voter = $app->getElection(actorRow($db,4),1);
    assertEquals([], $voter['assessments']); assertEquals([], $voter['topsis_results']); assertEquals(null,$voter['borda_result']);
    $new = $app->getElection($chair,2); assertEquals([], $new['criteria']); assertEquals(null,$new['borda_result']);
});
it('Historical assessment panel does not acquire panelists registered in a later cycle', function () {
    $db = finalizedDb(); $app = new Gdss\App($db); $chair = actorRow($db);
    $app->calculateBorda($chair); $app->approveDecision($chair,'Stored winner');
    $app->createElectionCycle($chair,'Later');
    $db->exec("INSERT INTO users(id,username,name,role,password_hash) VALUES(7,'later_member','Later Member','member','x')");
    assertEquals(3, $app->getElection($chair,1)['assessment_status']['total_panelists']);
});
it('Historical panel includes enrolled DM even if no assessment row was created', function () {
    $db = finalizedDb(); $app = new Gdss\App($db); $chair = actorRow($db);
    $app->calculateBorda($chair); $app->approveDecision($chair, 'Stored winner');
    $app->createElectionCycle($chair, 'Later');
    $db->exec("UPDATE decision_sessions SET status='ratified' WHERE id=2");
    $historical = $app->getAssessmentsStatus(2);
    assertEquals(3, $historical['total_panelists']);
    assertEquals(0, $historical['completed_panelists']);
});
it('Finalization rejects a matrix with the right count but wrong session pairs', function () {
    $db = createTestDb(); $app = new Gdss\App($db);
    $db->exec("INSERT INTO decision_sessions(id,title,status,created_by) VALUES(2,'Other','assessment',1); INSERT INTO candidates(id,session_id,name,is_finalized) VALUES(99,2,'Other candidate',1); UPDATE assessments SET candidate_id=99 WHERE id=(SELECT MIN(id) FROM assessments WHERE user_id=1)");
    rejected(422, fn() => $app->finalizeAssessmentsMe(actorRow($db)));
});
echo "Revision tests: {$passed} passed, {$failed} failed\n";
exit($failed ? 1 : 0);
