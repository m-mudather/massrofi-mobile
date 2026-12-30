import { useEffect, useState, useSyncExternalStore } from 'react'
import { View } from 'react-native'
import { registerLogoutCleanup, useApp } from '../auth/app-context'
import { useText } from '../i18n/use-text'
import { errorMessage, Row } from '../ui/forms'
import { AppText, Button } from '../ui/primitives'
import { useAppTheme } from '../ui/theme-context'

interface DeletedTransaction {
	userId: string
	data: Record<string, any>
}

let deleted: DeletedTransaction | null = null
let timer: ReturnType<typeof setTimeout> | null = null
const listeners = new Set<() => void>()

function setDeleted (value: DeletedTransaction | null) {
	if (timer) clearTimeout(timer)
	timer = null
	deleted = value
	for (const listener of listeners) listener()
}

function subscribe (listener: () => void) {
	listeners.add(listener)
	return () => {
		listeners.delete(listener)
	}
}

/** Keeps a deleted transaction briefly so the same user can restore it. */
export function rememberDeletedTransaction (
	userId: string,
	data: Record<string, any>,
) {
	setDeleted({ userId, data })
	timer = setTimeout(() => setDeleted(null), 15000)
}

/** Displays an undo action after deleting a transaction. */
export function TransactionUndo () {
	const app = useApp()
	const tr = useText()
	const { colors } = useAppTheme()
	const value = useSyncExternalStore(subscribe, () => deleted, () => deleted)
	const [isBusy, setIsBusy] = useState(false)
	const [error, setError] = useState<string | null>(null)

	useEffect(() => registerLogoutCleanup(async () => {
		setDeleted(null)
	}), [])

	if (!value || value.userId !== app.user?.id) return null

	const handleUndo = async () => {
		if (isBusy) return
		setIsBusy(true)
		setError(null)
		try {
			await app.mutate('Transaction', 'create', null, value.data)
			if (deleted === value) setDeleted(null)
		} catch (err) {
			setError(errorMessage(err))
		} finally {
			setIsBusy(false)
		}
	}

	return (
		<View
			accessibilityLiveRegion="polite"
			style={{
				padding: 12,
				gap: 8,
				backgroundColor: colors.surface,
				borderTopWidth: 1,
				borderColor: colors.border,
			}}
		>
			<AppText>{tr('Transaction deleted', 'تم حذف العملية')}</AppText>
			{error ? <AppText accessibilityRole="alert">{error}</AppText> : null}
			<Row>
				<Button
					label={tr('Undo', 'تراجع')}
					onPress={handleUndo}
					isLoading={isBusy}
				/>
				<Button
					label={tr('Dismiss', 'إخفاء')}
					variant="ghost"
					onPress={() => setDeleted(null)}
				/>
			</Row>
		</View>
	)
}
