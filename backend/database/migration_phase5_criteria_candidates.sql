-- =====================================================================
-- Phase 5 — Criteria Management & Candidate Nomination
-- Additive only: tidak ada DROP TABLE, DROP COLUMN, DELETE, atau UPDATE
-- terhadap data penilaian/voting/keputusan. Baris lama diberi session_id = 1
-- agar tetap terbaca sebagai data final sesi 1.
-- =====================================================================

-- 1. Kriteria: isolasi sesi + deskripsi + status finalisasi
ALTER TABLE `criteria`
    ADD COLUMN `session_id` INT NULL AFTER `id`,
    ADD COLUMN `description` TEXT NULL AFTER `name`,
    ADD COLUMN `is_finalized` TINYINT(1) NOT NULL DEFAULT 0,
    ADD COLUMN `updated_at` TIMESTAMP NULL DEFAULT NULL;

UPDATE `criteria`
    SET `session_id` = 1, `is_finalized` = 1
    WHERE `session_id` IS NULL;

ALTER TABLE `criteria`
    ADD CONSTRAINT `fk_criteria_session`
        FOREIGN KEY (`session_id`) REFERENCES `decision_sessions` (`id`) ON DELETE CASCADE,
    ADD INDEX `idx_criteria_session` (`session_id`);

-- 2. Kandidat: isolasi sesi + deskripsi + program kerja + status finalisasi
ALTER TABLE `candidates`
    ADD COLUMN `session_id` INT NULL AFTER `id`,
    ADD COLUMN `description` TEXT NULL AFTER `name`,
    ADD COLUMN `work_program` TEXT NULL AFTER `mission`,
    ADD COLUMN `is_finalized` TINYINT(1) NOT NULL DEFAULT 0,
    ADD COLUMN `updated_at` TIMESTAMP NULL DEFAULT NULL;

UPDATE `candidates`
    SET `session_id` = 1, `is_finalized` = 1
    WHERE `session_id` IS NULL;

ALTER TABLE `candidates`
    ADD CONSTRAINT `fk_candidates_session`
        FOREIGN KEY (`session_id`) REFERENCES `decision_sessions` (`id`) ON DELETE CASCADE,
    ADD INDEX `idx_candidates_session` (`session_id`);
