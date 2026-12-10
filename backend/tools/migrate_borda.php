<?php
declare(strict_types=1);

// Explicit offline migration only. Does not load .env or default database().
// Set PILPRESS_MIGRATION_DSN, PILPRESS_MIGRATION_USER, PILPRESS_MIGRATION_PASSWORD,
// then pass --database=the_exact_database_name --apply after taking a backup.
$options = getopt('', ['database:', 'apply']);
$target = $options['database'] ?? '';
$dsn = getenv('PILPRESS_MIGRATION_DSN') ?: '';
if (!isset($options['apply']) || !preg_match('/^[a-zA-Z0-9_]+$/', $target) || !str_starts_with($dsn, 'mysql:')) {
    fwrite(STDERR, "Refused: explicit mysql DSN, --database=NAME and --apply required. No defaults or .env used.\n");
    exit(2);
}
$db = new PDO($dsn, getenv('PILPRESS_MIGRATION_USER') ?: '', getenv('PILPRESS_MIGRATION_PASSWORD') ?: '', [PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC]);
if ($db->query('SELECT DATABASE()')->fetchColumn() !== $target) { throw new RuntimeException('Database ownership check failed.'); }
function rows(PDO $db, string $sql, array $args = []): array {
    $st = $db->prepare($sql); $st->execute($args); return $st->fetchAll();
}
function column(PDO $db, string $table, string $name): ?array {
    return rows($db, 'SELECT * FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?', [$table,$name])[0] ?? null;
}
$lockName = 'pilpress_borda_migration_' . $target;
$lock = rows($db, 'SELECT GET_LOCK(?, 0) AS acquired', [$lockName]);
if ((int)$lock[0]['acquired'] !== 1) { throw new RuntimeException('Migration already running.'); }
try {
    // Require phase-5 schema, never guess/backfill a historical session.
    foreach (['criteria','candidates'] as $table) {
        if (!column($db,$table,'session_id') || !column($db,$table,'is_finalized')) { throw new RuntimeException('Apply phase-5 prerequisites first.'); }
    }
    if (rows($db,'SELECT session_id, code FROM criteria GROUP BY session_id, code HAVING COUNT(*) > 1 LIMIT 1')) { throw new RuntimeException('Duplicate session-local criteria: resolve manually before migration.'); }
    $tables = ['users','decision_sessions','criteria','candidates','assessments','assessment_status','voting_rounds','votes','final_decisions','session_voters','audit_logs'];
    $before = [];
    foreach ($tables as $table) { $before[$table] = rows($db,"SELECT * FROM `{$table}` ORDER BY " . ($table === 'session_voters' ? 'session_id,user_id' : 'id')); }
    $indexes = rows($db,'SELECT INDEX_NAME, NON_UNIQUE, GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) AS cols FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? GROUP BY INDEX_NAME, NON_UNIQUE',['criteria']);
    $local = array_filter($indexes, fn($i)=>(int)$i['NON_UNIQUE']===0 && $i['cols']==='session_id,code');
    if (!$local) { $db->exec('ALTER TABLE criteria ADD UNIQUE KEY uq_criteria_session_code (session_id, code)'); }
    foreach ($indexes as $index) {
        if ((int)$index['NON_UNIQUE'] === 0 && $index['cols'] === 'code') {
            $name = str_replace('`','``',$index['INDEX_NAME']);
            $db->exec("ALTER TABLE criteria DROP INDEX `{$name}`");
        }
    }
    if (!column($db,'final_decisions','decision_method')) { $db->exec("ALTER TABLE final_decisions ADD COLUMN decision_method VARCHAR(20) NOT NULL DEFAULT 'legacy_vote'"); }
    if (column($db,'final_decisions','round_id')['IS_NULLABLE'] !== 'YES') { $db->exec('ALTER TABLE final_decisions MODIFY round_id INT NULL'); }
    $db->exec('CREATE TABLE IF NOT EXISTS borda_snapshots (
        session_id INT PRIMARY KEY, calculated_by INT NOT NULL, calculated_at DATETIME NOT NULL, result_json LONGTEXT NOT NULL,
        CONSTRAINT fk_borda_session FOREIGN KEY(session_id) REFERENCES decision_sessions(id),
        CONSTRAINT fk_borda_user FOREIGN KEY(calculated_by) REFERENCES users(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci');
    foreach ($tables as $table) {
        $after = rows($db,"SELECT * FROM `{$table}` ORDER BY " . ($table === 'session_voters' ? 'session_id,user_id' : 'id'));
        foreach ($after as &$row) { if ($table === 'final_decisions' && !array_key_exists('decision_method', $before[$table][0] ?? [])) { unset($row['decision_method']); } }
        unset($row);
        if ($before[$table] !== $after) { throw new RuntimeException('Legacy rows changed: '.$table.'. DDL is not transactional; restore/inspect backup.'); }
    }
    echo "Migration complete; legacy rows unchanged; rerun safe.\n";
} finally {
    rows($db,'SELECT RELEASE_LOCK(?)',[$lockName]);
}
