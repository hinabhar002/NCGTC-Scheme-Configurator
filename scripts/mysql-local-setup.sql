CREATE DATABASE IF NOT EXISTS ncgtc_local
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

-- Create a dedicated local application user in MySQL Workbench or the MySQL
-- command line, replacing the placeholder with a password you choose:
-- CREATE USER 'ncgtc_app'@'localhost' IDENTIFIED BY 'choose-a-local-password';
-- GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES,
--   CREATE ROUTINE, ALTER ROUTINE, EXECUTE
--   ON ncgtc_local.* TO 'ncgtc_app'@'localhost';
-- FLUSH PRIVILEGES;

-- Back up and restore the configured local database from the project root:
--   pnpm db:backup
--   pnpm db:restore -- backups/mysql/<database>-<timestamp>.sql
-- Restore replaces matching tables. The command asks you to type the configured
-- database name before it imports the SQL file.

-- Optional integration test against a disposable MySQL server/database. Use
-- separate test-server credentials with permission to create and drop databases;
-- never point MYSQL_TEST_* at a production or important local server:
--   MYSQL_LOCAL_INIT_TEST_ALLOW_CREATE_DROP=1
--   MYSQL_TEST_HOST=127.0.0.1
--   MYSQL_TEST_PORT=3306
--   MYSQL_TEST_USER=mysql_test_admin
--   MYSQL_TEST_PASSWORD=<test-server-password>
--   pnpm --filter @workspace/api-server test:mysql-local-initializer
-- The test creates an empty ncgtc_local_init_it_* database, starts the local API
-- initializer, stores fixture scheme data, removes only generated dynamic tables
-- and procedures in that database, then restarts the initializer and verifies
-- that those structures are recreated. It drops only its generated database.
--
-- Backup/restore integration test:
--   MYSQL_BACKUP_TEST_ALLOW_CREATE_DROP=1
--   MYSQL_TEST_HOST=127.0.0.1
--   MYSQL_TEST_PORT=3306
--   MYSQL_TEST_USER=mysql_test_admin
--   MYSQL_TEST_PASSWORD=<test-server-password>
--   pnpm db:test-restore
-- The test generates a unique ncgtc_backup_it_* database name, refuses to use an
-- existing database or the configured application database, and removes only
-- the database it created.
