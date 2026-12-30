export type Entity =
	| 'Account'
	| 'BankAccount'
	| 'Category'
	| 'CategoryItem'
	| 'Contact'
	| 'Debt'
	| 'Budget'
	| 'SavingsGoal'
	| 'RecurringRule'
	| 'Transaction'
	| 'ShoppingList'
	| 'ListItem'
	| 'Transfer'

// Financial records mirror the API's JSON representation.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface Data {
	id: string
	[key: string]: any
}

export type MutationType = 'create' | 'update' | 'delete' | 'action'
export type SyncStatus = 'pending' | 'rejected' | 'conflict' | 'applied'

export interface Mutation {
	mutationId: string
	entity: Entity
	entityId: string
	type: MutationType
	baseVersion: number
	changes: Record<string, any>
	resolution?: {
		choice: 'local' | 'server'
		serverVersion: number
	}
}

export interface AffectedAccount {
	id: string
	name: string
	currency: string
	serverBalance: number
	localBalance: number
}

export interface ConflictInfo {
	base: Data | null
	local: Data | null
	server: Data | null
	serverVersion: number
	fields: string[]
	affectedAccounts?: AffectedAccount[]
}

export interface QueuedMutation {
	seq: number
	mutation: Mutation
	status: SyncStatus
	attempted: boolean
	chained: boolean
	base: Data | null
	createdAt: string
	conflict?: ConflictInfo
	error?: string
	code?: string
	resultVersion?: number
}

export interface StoredRecord {
	entity: Entity
	entityId: string
	version: number
	data: Data
}

export interface PullChange {
	entity: Entity
	entityId: string
	version: number
	deleted: boolean
	data: Data | null
}

export interface PullResponse {
	changes: PullChange[]
	cursor: string
	hasMore: boolean
	reset: boolean
	resetDone: boolean
}

export interface PushResult {
	mutationId: string
	status: 'applied' | 'conflict' | 'rejected'
	version?: number
	record?: Data | null
	error?: string
	code?: string
	base?: Data | null
	local?: Data | null
	server?: Data | null
	serverVersion?: number
	fields?: string[]
	affectedAccounts?: AffectedAccount[]
}

export type SqlValue = string | number | null

/** Minimal database interface shared by Expo SQLite and Node tests. */
export interface SqlDatabase {
	exec (sql: string): Promise<void>
	run (sql: string, params?: SqlValue[]): Promise<void>
	all<T = Record<string, any>> (sql: string, params?: SqlValue[]): Promise<T[]>
	close (): Promise<void>
}

export interface SyncTransport {
	push (mutations: Mutation[]): Promise<{ results: PushResult[] }>
	pull (cursor: string | null, limit?: number): Promise<PullResponse>
}

export interface ViewState {
	records: Record<Entity, Data[]>
	queue: QueuedMutation[]
	lastSyncedAt: string | null
}

export const ENTITIES: Entity[] = [
	'Account',
	'BankAccount',
	'Category',
	'CategoryItem',
	'Contact',
	'Debt',
	'Budget',
	'SavingsGoal',
	'RecurringRule',
	'Transaction',
	'ShoppingList',
	'ListItem',
	'Transfer',
]

/** Creates a stable composite key for a synchronized record. */
export function recordKey (entity: Entity, id: string): string {
	return `${entity}:${id}`
}
