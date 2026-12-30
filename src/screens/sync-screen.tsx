import { useState } from 'react'
import { View } from 'react-native'
import { useI18n } from '../i18n/i18n-context'
import { useText } from '../i18n/use-text'
import { formatMoney } from '../lib/money'
import type { Data } from '../sync/types'
import { confirmAction, errorMessage, Row, useFinance } from '../ui/forms'
import { AppText, Button, Card, Screen, StateMessage } from '../ui/primitives'

const FIELD_LABELS: Record<string, [string, string]> = {
	name: ['Name', 'الاسم'],
	nameAr: ['Arabic name', 'الاسم بالعربية'],
	nameEn: ['English name', 'الاسم بالإنجليزية'],
	title: ['Title', 'العنوان'],
	amount: ['Amount', 'المبلغ'],
	note: ['Note', 'ملاحظة'],
	date: ['Date', 'التاريخ'],
	type: ['Type', 'النوع'],
	bankAccountId: ['Bank account', 'الحساب البنكي'],
	fromBankAccountId: ['From account', 'من الحساب'],
	toBankAccountId: ['To account', 'إلى الحساب'],
	accountId: ['Wallet', 'المحفظة'],
	categoryId: ['Category', 'التصنيف'],
	receiptData: ['Receipt', 'الإيصال'],
}

/** Shows queued changes and lets the user resolve conflicts. */
export function SyncScreen () {
	const f = useFinance()
	const tr = useText()
	const { locale } = useI18n()
	const [error, setError] = useState<string | null>(null)

	const run = async (action: () => Promise<unknown>, sync = false) => {
		setError(null)
		try {
			await action()
			if (sync) await f.syncNow()
		} catch (err) {
			setError(errorMessage(err))
		}
	}

	const valueText = (key: string, value: any): string => {
		if (value === null || value === undefined || value === '') return '—'
		if (key === 'receiptData') return tr('Attached', 'مرفق')
		if (key === 'bankAccountId' || key === 'fromBankAccountId' || key === 'toBankAccountId') {
			return f.find('BankAccount', value)?.name || String(value)
		}
		if (key === 'accountId') return f.find('Account', value)?.name || String(value)
		if (key === 'categoryId') return f.name(f.find('Category', value)) || String(value)
		return typeof value === 'object' ? JSON.stringify(value) : String(value)
	}

	const renderVersion = (title: string, record: Data | null, fields: string[]) => (
		<View style={{ gap: 4, paddingVertical: 6 }}>
			<AppText variant="heading">{title}</AppText>
			{record ? fields.map((key) => (
				<AppText key={key}>
					{FIELD_LABELS[key]?.[locale === 'ar' ? 1 : 0] || key}: {valueText(key, record[key])}
				</AppText>
			)) : <AppText isMuted>{tr('Deleted or unavailable', 'محذوف أو غير متاح')}</AppText>}
		</View>
	)

	const statuses = {
		pending: tr('Pending', 'قيد الانتظار'),
		applied: tr('Saved on server', 'تم الحفظ على الخادم'),
		conflict: tr('Conflict', 'تعارض'),
		rejected: tr('Rejected', 'مرفوض'),
	}

	return (
		<Screen title={tr('Synchronization', 'المزامنة')} onBack={f.goBack}>
			<Card>
				<AppText>
					{f.isOnline ? tr('Online', 'متصل') : tr('Offline', 'غير متصل')}
				</AppText>
				<AppText isMuted>
					{tr('Last synchronized', 'آخر مزامنة')}: {
						f.view.lastSyncedAt
							? new Date(f.view.lastSyncedAt).toLocaleString(locale === 'ar' ? 'ar-SA' : 'en-US')
							: tr('Never', 'لم تتم بعد')
					}
				</AppText>
				{f.syncError ? <AppText accessibilityRole="alert">{f.syncError}</AppText> : null}
				<Button label={tr('Synchronize now', 'مزامنة الآن')} onPress={() => void f.syncNow()} isLoading={f.isSyncing} />
			</Card>
			{error ? <AppText accessibilityRole="alert">{error}</AppText> : null}
			{f.view.queue.length === 0 ? (
				<StateMessage title={tr('No pending changes', 'لا توجد تغييرات معلقة')} />
			) : null}
			{f.view.queue.map((item) => {
				const m = item.mutation
				const record = f.find(m.entity, m.entityId)
				const conflict = item.conflict
				const fields = conflict
					? [...new Set([
							...conflict.fields,
							...Object.keys(m.changes).filter((key) => key !== 'action'),
						])]
					: Object.keys(m.changes)
				return (
					<Card key={m.mutationId}>
						<AppText variant="heading">
							{f.name(record) || record?.note || m.changes.note || m.changes.name || (
								m.type === 'create'
									? tr('New record', 'سجل جديد')
									: m.type === 'delete'
										? tr('Deleted record', 'سجل محذوف')
										: tr('Updated record', 'سجل معدّل')
							)}
						</AppText>
						<AppText>{statuses[item.status]}</AppText>
						{item.error ? <AppText accessibilityRole="alert">{item.error}</AppText> : null}
						{conflict ? (
							<>
								<AppText>
									{tr(
										'This record changed on another device. Choose which version to keep.',
										'تغيّر هذا السجل على جهاز آخر. اختر النسخة التي تريد الاحتفاظ بها.',
									)}
								</AppText>
								{renderVersion(tr('Original', 'الأصل'), conflict.base, fields)}
								{renderVersion(
									tr('This device', 'هذا الجهاز'),
									m.type === 'delete' ? null : conflict.local || { ...item.base, ...m.changes, id: m.entityId },
									fields,
								)}
								{renderVersion(tr('Server', 'الخادم'), conflict.server, fields)}
								{(conflict.affectedAccounts || []).map((account) => (
									<View key={account.id}>
										<AppText>{account.name}</AppText>
										<AppText>
											{tr('Server balance', 'رصيد الخادم')}: {formatMoney(account.serverBalance, account.currency, locale)}
										</AppText>
										<AppText>
											{tr('Balance with this device’s change', 'الرصيد مع تغيير هذا الجهاز')}: {formatMoney(account.localBalance, account.currency, locale)}
										</AppText>
									</View>
								))}
								<Row>
									<Button
										label={tr('Keep this device’s version', 'الاحتفاظ بنسخة هذا الجهاز')}
										onPress={() => void run(() => f.store!.resolve(m.mutationId, 'local'), true)}
									/>
									<Button
										label={tr('Keep server version', 'الاحتفاظ بنسخة الخادم')}
										variant="secondary"
										onPress={() => void run(() => f.store!.resolve(m.mutationId, 'server'), true)}
									/>
								</Row>
							</>
						) : null}
						{item.status === 'rejected' ? (
							<Row>
								<Button label={tr('Retry', 'إعادة المحاولة')} variant="secondary" onPress={() => void run(() => f.store!.retry(m.mutationId), true)} />
								<Button
									label={tr('Discard', 'تجاهل')}
									variant="ghost"
									onPress={() => void run(async () => {
										const ok = await confirmAction(
											tr('Discard change?', 'تجاهل التغيير؟'),
											tr('Later changes to this record will also be discarded.', 'سيتم أيضًا تجاهل التغييرات اللاحقة على هذا السجل.'),
											tr('Discard', 'تجاهل'),
											tr('Cancel', 'إلغاء'),
										)
										if (ok) await f.store!.discard(m.mutationId)
									})}
								/>
							</Row>
						) : null}
					</Card>
				)
			})}
		</Screen>
	)
}
