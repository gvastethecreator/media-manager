import express, { type NextFunction, type Response } from 'express';
import {
	BackupRequestError,
	getBackupOperation,
	listBackups,
	startBackup,
	startRestore,
} from '@/server/services/database-backups.service';

const router = express.Router();

function sendBackupError(error: unknown, res: Response, next: NextFunction): void {
	if (error instanceof BackupRequestError) {
		res.status(error.status).json({ code: error.code, message: error.message });
		return;
	}
	next(error);
}

// GET /api/backups - verified backups in the backup directory plus the latest create/restore operation.
router.get('/', async (_req, res, next) => {
	try {
		res.json({ backups: await listBackups(), operation: getBackupOperation() });
	} catch (error) {
		sendBackupError(error, res, next);
	}
});

// POST /api/backups - start a verified backup of the live database. Poll GET for the result.
router.post('/', (_req, res, next) => {
	try {
		res.status(202).json({ operation: startBackup() });
	} catch (error) {
		sendBackupError(error, res, next);
	}
});

// POST /api/backups/:id/restore - restore a listed backup into a new file. The live database is never touched.
router.post('/:id/restore', async (req, res, next) => {
	try {
		res.status(202).json({ operation: await startRestore(req.params.id) });
	} catch (error) {
		sendBackupError(error, res, next);
	}
});

export default router;
