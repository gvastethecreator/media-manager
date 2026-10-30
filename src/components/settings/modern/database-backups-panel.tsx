import { Archive, RefreshCw, RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { type DatabaseBackup, useDatabaseBackups, useStartBackupOperation } from '@/lib/api/backups';
import { toastService } from '@/lib/ui/toast';
import { formatBytes } from '@/lib/utils/format.utils';
import { SettingsCard } from './settings-card';

const ACTIVATION_STEPS =
	'Media Manager keeps using the current library; it was not changed. To switch to the restored copy, quit Media Manager, then start it with DATABASE_URL pointing at the restored file, or replace the library database with it while the app is stopped (move the current file and its -wal/-shm files aside first).';

export function DatabaseBackupsPanel() {
	const backupsQuery = useDatabaseBackups();
	const startOperation = useStartBackupOperation();
	const [pendingRestore, setPendingRestore] = useState<DatabaseBackup | null>(null);
	const watchedOperation = useRef<string | null>(null);
	const operation = backupsQuery.data?.operation ?? null;
	const running = operation?.status === 'running' || startOperation.isPending;

	useEffect(() => {
		if (!operation) return;
		if (operation.status === 'running') {
			watchedOperation.current = operation.startedAt;
			return;
		}
		if (watchedOperation.current !== operation.startedAt) return;
		watchedOperation.current = null;
		if (operation.status === 'failed') {
			toastService.error(`${operation.kind === 'create' ? 'Backup' : 'Restore'} failed: ${operation.message}`);
		} else if (operation.kind === 'create') {
			toastService.success('Backup created and verified');
		} else {
			toastService.success(`Restored copy created: ${operation.restoredFile}`);
		}
	}, [operation]);

	useEffect(() => {
		if (backupsQuery.error) toastService.error(`Could not load backups: ${backupsQuery.error.message}`);
	}, [backupsQuery.error]);

	const run = (backupId?: string) =>
		startOperation.mutate(
			{ backupId },
			{ onError: (error) => toastService.error(`Could not start the operation: ${error.message}`) }
		);

	const backups = backupsQuery.data?.backups ?? [];
	const lastRestore = operation?.kind === 'restore' && operation.status === 'succeeded' ? operation : null;

	return (
		<SettingsCard
			color="var(--entity-collection)"
			description="Verified SQLite snapshots stored outside the workspace. Restoring never overwrites the live library."
			icon={<Archive />}
			title="Backups"
			variant="outlined"
		>
			<div className="space-y-4">
				<div className="flex flex-wrap items-center justify-between gap-3">
					<p className="text-muted-foreground text-sm" role="status">
						{running
							? operation?.kind === 'restore'
								? 'Verifying the backup and writing a restored copy...'
								: 'Creating a snapshot and verifying that it restores...'
							: `${backups.length} backup${backups.length === 1 ? '' : 's'}`}
					</p>
					<Button disabled={running} onClick={() => run()} size="sm">
						<RefreshCw className={running ? 'mr-2 h-4 w-4 animate-spin' : 'mr-2 h-4 w-4'} />
						{running && operation?.kind !== 'restore' ? 'Creating backup...' : 'Create backup'}
					</Button>
				</div>

				{lastRestore && (
					<div className="space-y-1 rounded-lg border bg-muted/30 p-3 text-sm">
						<p className="font-medium text-foreground">
							Restored copy ready: <span className="font-mono">{lastRestore.restoredFile}</span>
						</p>
						<p className="text-muted-foreground">
							It is in the &quot;restored&quot; folder of the backup directory. {ACTIVATION_STEPS}
						</p>
					</div>
				)}

				{backups.length === 0 && !backupsQuery.isLoading ? (
					<p className="text-muted-foreground text-sm">No backups yet.</p>
				) : (
					<ul className="divide-y rounded-lg border">
						{backups.map((backup) => (
							<li className="flex flex-wrap items-center justify-between gap-3 p-3" key={backup.id}>
								<div className="min-w-0 space-y-1">
									<p className="truncate font-mono text-foreground text-xs">{backup.id}</p>
									<div className="flex flex-wrap items-center gap-2 text-muted-foreground text-xs">
										<span>{new Date(backup.createdAt).toLocaleString()}</span>
										<span>{formatBytes(backup.byteSize)}</span>
										{backup.restoreVerified && <Badge variant="outline">Verified</Badge>}
										<span className="font-mono" title={backup.sha256}>
											SHA-256 {backup.sha256.slice(0, 12)}
										</span>
									</div>
								</div>
								<Button disabled={running} onClick={() => setPendingRestore(backup)} size="sm" variant="outline">
									<RotateCcw className="mr-2 h-4 w-4" />
									Restore
								</Button>
							</li>
						))}
					</ul>
				)}
			</div>

			<AlertDialog onOpenChange={(open) => !open && setPendingRestore(null)} open={pendingRestore !== null}>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>Restore this backup?</AlertDialogTitle>
						<AlertDialogDescription>
							The backup from {pendingRestore ? new Date(pendingRestore.createdAt).toLocaleString() : ''} is verified
							again and copied to a new file in the &quot;restored&quot; folder of the backup directory. This does not
							replace the library you are using now. To use the restored copy you must restart Media Manager with it.
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel>Cancel</AlertDialogCancel>
						<AlertDialogAction
							onClick={() => {
								if (pendingRestore) run(pendingRestore.id);
								setPendingRestore(null);
							}}
						>
							Create restored copy
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</SettingsCard>
	);
}
