import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from './client';

export interface DatabaseBackup {
	appVersion: string | null;
	byteSize: number;
	createdAt: string;
	id: string;
	restoreVerified: boolean;
	schemaVersion: number | null;
	sha256: string;
}

export interface BackupOperation {
	backupId: string | null;
	finishedAt: string | null;
	kind: 'create' | 'restore';
	message: string | null;
	restoredFile: string | null;
	startedAt: string;
	status: 'failed' | 'running' | 'succeeded';
}

interface BackupsResponse {
	backups: DatabaseBackup[];
	operation: BackupOperation | null;
}

const backupsKey = ['database-backups'] as const;

export function useDatabaseBackups() {
	return useQuery({
		queryFn: () => apiClient.get<BackupsResponse>('/backups'),
		queryKey: backupsKey,
		// Create and restore run in the background on the server; poll until the operation settles.
		refetchInterval: (query) => (query.state.data?.operation?.status === 'running' ? 1000 : false),
	});
}

export function useStartBackupOperation() {
	const queryClient = useQueryClient();
	return useMutation<{ operation: BackupOperation }, Error, { backupId?: string }>({
		mutationFn: ({ backupId }) =>
			apiClient.post(backupId ? `/backups/${encodeURIComponent(backupId)}/restore` : '/backups'),
		onSuccess: () => queryClient.invalidateQueries({ queryKey: backupsKey }),
	});
}
