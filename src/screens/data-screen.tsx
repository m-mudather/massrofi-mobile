import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { api, ApiError } from '../api/client'
import { useApp } from '../auth/app-context'
import { localDay } from '../features/reports/analytics'
import { pickDocument, useReportFiles, type PickedFile } from '../features/reports/files'
import {
	ErrorText,
	ExportPanel,
	FileStatus,
	FilterControls,
	SavedFiles,
	useReportFilters,
} from '../features/reports/report-controls'
import { useI18n } from '../i18n/i18n-context'
import { useText } from '../i18n/use-text'
import { labelFor } from '../lib/finance'
import { formatMoney } from '../lib/money'
import { confirmAction, Row, Select, useFinance } from '../ui/forms'
import { AppText, Button, Card, Loading, Screen, StateMessage } from '../ui/primitives'

interface ImportPreview {
	validRows: number
	invalidRows: Array<{ row: number; message: string }>
	sampleRows: Array<{
		date: string
		type: string
		amount: number
		bank?: string
		category?: string
		item?: string
		note?: string
	}>
	banksToCreate: string[]
	categoriesToCreate: string[]
	itemsToCreate: string[]
	wouldUseDefaultBank: boolean
}

interface ImportResult {
	imported: number
	failed: number
	total: number
	createdBanks: string[]
	createdCategories: string[]
	createdItems: string[]
	errors: Array<{ row: number; message: string }>
}

interface BackupData extends Record<string, unknown> {
	version?: number
	exportedAt?: string
	accounts: unknown[]
	bankAccounts: unknown[]
	categories: unknown[]
	categoryItems: unknown[]
	contacts: unknown[]
	transactions: unknown[]
}

interface RestoreResult {
	createdAccounts: number
	createdBanks: number
	createdCategories: number
	createdItems: number
	createdContacts: number
	importedTransactions: number
	failedTransactions: number
	totalTransactions: number
}

function NameList ({ title, names }: { title: string; names?: string[] }) {
	if (!names?.length) return null
	return (
		<View style={{ gap: 2 }}>
			<AppText>{title} ({names.length})</AppText>
			<AppText variant="caption" isMuted>{names.join('، ')}</AppText>
		</View>
	)
}

function DataContent () {
	const f = useFinance()
	const tr = useText()
	const { locale } = useI18n()
	const files = useReportFiles()
	const filters = useReportFilters()
	const writable = f.records.Account.filter(
		(w) => !w.isArchived && f.canWrite(w.id),
	)
	const [walletId, setWalletId] = useState(() => {
		if (f.walletId && writable.some((w) => w.id === f.walletId)) return f.walletId
		return writable[0]?.id || ''
	})
	const [invalid, setInvalid] = useState<{ key: 'wallet' | 'bank'; message: string }>()
	const [bankId, setBankId] = useState('')
	const [importFile, setImportFile] = useState<PickedFile | null>(null)
	const [preview, setPreview] = useState<ImportPreview | null>(null)
	const [importResult, setImportResult] = useState<ImportResult | null>(null)
	const [backupFile, setBackupFile] = useState<string | null>(null)
	const [backup, setBackup] = useState<BackupData | null>(null)
	const [restoreResult, setRestoreResult] = useState<RestoreResult | null>(null)
	const mounted = useRef(true)

	useEffect(() => {
		mounted.current = true
		return () => {
			mounted.current = false
		}
	}, [])

	const firstWritableId = writable[0]?.id || ''
	useEffect(() => {
		if (!walletId && firstWritableId) setWalletId(firstWritableId)
	}, [walletId, firstWritableId])

	const wallet = writable.find((w) => w.id === walletId)
	const banks = f.records.BankAccount.filter(
		(b) => b.accountId === walletId && !b.isArchived &&
			(!b.userId || b.userId === f.user?.id),
	)
	const canConnect = f.isOnline && !f.isSessionExpired
	const isDisabled = Boolean(files.busy)

	const sync = async () => {
		files.assertUser()
		await f.syncNow()
		files.assertUser()
		// A concurrent synchronization may have started before the server write.
		await f.syncNow()
		files.assertUser()
		if (!f.store) throw new Error(tr('Sign in to continue', 'سجّل الدخول للمتابعة'))
		return f.store.read()
	}

	const prepareWrite = async () => {
		files.requireOnline()
		if (!f.store) throw new Error(tr('Sign in to continue', 'سجّل الدخول للمتابعة'))
		await f.syncNow()
		files.assertUser()
		const state = await f.store.read()
		if (state.queue.length > 0) {
			throw new Error(tr(
				'Synchronize or resolve pending changes before importing or restoring data.',
				'زامن التغييرات المعلّقة أو عالجها قبل استيراد البيانات أو استعادتها.',
			))
		}
	}

	const download = (key: string, path: string, name: string) =>
		void files.run(key, async () => {
			const file = await files.download(path, name)
			await files.share(file)
		})

	const importPayload = () => {
		if (!importFile) {
			throw new Error(tr('Choose a file first.', 'اختر ملفًا أولًا.'))
		}
		if (!wallet) {
			setInvalid({ key: 'wallet', message: tr('Choose a writable wallet', 'اختر محفظة يمكنك إضافة عمليات إليها') })
			return null
		}
		if (bankId && !banks.some(b => b.id === bankId)) {
			setInvalid({ key: 'bank', message: tr('Choose an available account', 'اختر حسابًا متاحًا') })
			return null
		}
		setInvalid(undefined)
		return {
			accountId: wallet.id,
			...(bankId ? { bankAccountId: bankId } : {}),
			filename: importFile.name,
			contentBase64: importFile.content,
		}
	}

	const chooseImport = () => void files.run('pick-import', async () => {
		files.assertUser()
		const picked = await pickDocument('import', tr)
		files.assertUser()
		if (!picked || !mounted.current) return
		setImportFile(picked)
		setPreview(null)
		setImportResult(null)
	})

	const showPreview = () => void files.run('preview', async () => {
		files.requireOnline()
		const payload = importPayload()
		if (!payload) return
		setPreview(null)
		const result = await api<ImportPreview>('/api/imports/preview', {
			method: 'POST',
			json: payload,
			timeoutMs: 120000,
		})
		files.assertUser()
		if (mounted.current) setPreview(result)
	})

	const confirmImport = () => void files.run('import', async () => {
		if (!preview || preview.validRows === 0 || preview.validRows > 500) return
		const payload = importPayload()
		if (!payload) return
		const ok = await confirmAction(
			tr('Confirm import', 'تأكيد الاستيراد'),
			tr(
				`Import ${preview.validRows} valid transactions into “${wallet?.name}”? Invalid rows will be skipped.`,
				`هل تريد استيراد ${preview.validRows} عملية صحيحة إلى «${wallet?.name}»؟ سيتم تخطي الصفوف غير الصحيحة.`,
			),
			tr('Import', 'استيراد'),
			tr('Cancel', 'إلغاء'),
		)
		if (!ok) return
		await prepareWrite()
		let result: ImportResult
		try {
			result = await api<ImportResult>('/api/imports/transactions', {
				method: 'POST',
				json: payload,
				timeoutMs: 180000,
			})
		} catch (err) {
			if (err instanceof ApiError && (err.status === 0 || err.status >= 500)) {
				files.assertUser()
				if (mounted.current) setPreview(null)
				await f.syncNow()
				throw new Error(tr(
					'The import result is unknown. Check your transaction history before importing again to avoid duplicates. Your file is still selected.',
					'نتيجة الاستيراد غير معروفة. تحقق من سجل العمليات قبل إعادة الاستيراد لتجنب التكرار. لا يزال ملفك محددًا.',
				))
			}
			throw err
		}
		files.assertUser()
		if (mounted.current) {
			setImportResult(result)
			setPreview(null)
			setImportFile(null)
		}
		await sync()
	})

	const parseBackup = (text: string): BackupData => {
		let parsed: unknown
		try {
			parsed = JSON.parse(text.replace(/^\uFEFF/, ''))
		} catch {
			throw new Error(tr(
				'The selected file does not contain valid JSON.',
				'الملف المحدد لا يحتوي على JSON صالح.',
			))
		}
		if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
			throw new Error(tr('Invalid backup file.', 'ملف النسخة الاحتياطية غير صالح.'))
		}
		const data = parsed as Record<string, unknown>
		const required = [
			'accounts', 'bankAccounts', 'categories',
			'categoryItems', 'contacts', 'transactions',
		]
		for (const key of required) {
			const value = data[key]
			if (
				!Array.isArray(value) ||
				value.some((item) => !item || typeof item !== 'object' || Array.isArray(item))
			) {
				throw new Error(tr(
					`Invalid backup file: missing or invalid “${key}”.`,
					`ملف النسخة الاحتياطية غير صالح: الحقل «${key}» مفقود أو غير صحيح.`,
				))
			}
		}
		if (data.version !== undefined && data.version !== 1) {
			throw new Error(tr(
				'This backup version is not supported.',
				'إصدار النسخة الاحتياطية هذا غير مدعوم.',
			))
		}
		if ((data.transactions as unknown[]).length > 5000) {
			throw new Error(tr(
				'A backup can restore at most 5,000 transactions at once.',
				'يمكن استعادة 5000 عملية كحد أقصى في المرة الواحدة.',
			))
		}
		return data as BackupData
	}

	const chooseBackup = () => void files.run('pick-backup', async () => {
		files.assertUser()
		const picked = await pickDocument('backup', tr)
		files.assertUser()
		if (!picked || !mounted.current) return
		setBackup(null)
		setBackupFile(null)
		setRestoreResult(null)
		const parsed = parseBackup(picked.content)
		setBackup(parsed)
		setBackupFile(picked.name)
	})

	const restore = () => void files.run('restore', async () => {
		if (!backup) return
		const ok = await confirmAction(
			tr('Restore backup', 'استعادة النسخة الاحتياطية'),
			tr(
				`Merge this backup into your account and add ${backup.transactions.length} transactions? Restoring the same backup again can duplicate transactions.`,
				`هل تريد دمج هذه النسخة مع حسابك وإضافة ${backup.transactions.length} عملية؟ قد تؤدي استعادة النسخة نفسها مرة أخرى إلى تكرار العمليات.`,
			),
			tr('Restore and merge', 'استعادة ودمج'),
			tr('Cancel', 'إلغاء'),
		)
		if (!ok) return
		await prepareWrite()
		let result: RestoreResult
		try {
			result = await api<RestoreResult>('/api/backup/restore', {
				method: 'POST',
				json: { data: backup, mode: 'merge' },
				timeoutMs: 300000,
			})
		} catch (err) {
			if (err instanceof ApiError && (err.status === 0 || err.status >= 500)) {
				files.assertUser()
				await f.syncNow()
				throw new Error(tr(
					'The restore result is unknown. Check your data before trying again, because some records may already have been restored. Your backup remains selected.',
					'نتيجة الاستعادة غير معروفة. تحقق من بياناتك قبل المحاولة مجددًا، فقد تكون بعض السجلات قد استُعيدت. لا تزال النسخة الاحتياطية محددة.',
				))
			}
			throw err
		}
		files.assertUser()
		if (mounted.current) {
			setRestoreResult(result)
			setBackup(null)
			setBackupFile(null)
		}
		await sync()
	})

	const title = tr('Import, export, and backup', 'الاستيراد والتصدير والنسخ الاحتياطي')
	const onBack = f.canGoBack ? f.goBack : undefined
	if (!f.store) return <Screen title={title} onBack={onBack}><Loading /></Screen>

	return (
		<Screen title={title} onBack={onBack}>
			{!f.isOnline ? (
				<Card>
					<AppText>
						{tr(
							'You are offline. Importing, server exports, and backups require a connection. Local CSV and PDF exports remain available.',
							'أنت غير متصل. يتطلب الاستيراد وتصدير الخادم والنسخ الاحتياطي اتصالًا. يظل تصدير CSV وPDF المحلي متاحًا.',
						)}
					</AppText>
				</Card>
			) : null}
			{f.isSessionExpired ? (
				<Card>
					<ErrorText message={tr(
						'Your session expired. Sign in again to use server features.',
						'انتهت جلستك. سجّل الدخول مرة أخرى لاستخدام ميزات الخادم.',
					)} />
				</Card>
			) : null}
			{f.view.queue.length > 0 ? (
				<Card>
					<AppText>
						{tr('Changes awaiting synchronization', 'تغييرات بانتظار المزامنة')}: {f.view.queue.length}
					</AppText>
					<Button
						label={tr('View synchronization', 'عرض المزامنة')}
						variant="ghost"
						onPress={() => f.navigate('sync')}
					/>
				</Card>
			) : null}
			{f.syncError ? (
				<Card>
					<ErrorText message={tr(
						'Synchronization failed. Your local data may be out of date.',
						'فشلت المزامنة. قد لا تكون بياناتك المحلية محدثة.',
					)} />
					<AppText variant="caption" isMuted>{f.syncError}</AppText>
					<Button
						label={tr('Retry synchronization', 'إعادة المزامنة')}
						variant="secondary"
						isDisabled={!canConnect || isDisabled}
						onPress={() => void files.run('sync', async () => {
							await sync()
						})}
					/>
				</Card>
			) : null}
			<FileStatus files={files} />

			<Card>
				<AppText variant="heading">{tr('Import templates', 'قوالب الاستيراد')}</AppText>
				<AppText isMuted>
					{tr(
						'Download a template and fill in your transactions. Each import supports up to 500 transactions.',
						'نزّل قالبًا وأدخل عملياتك. يدعم كل استيراد ما يصل إلى 500 عملية.',
					)}
				</AppText>
				<Row>
					<Button
						label={tr('CSV template', 'قالب CSV')}
						variant="secondary"
						isLoading={files.busy === 'template-csv'}
						isDisabled={isDisabled || !canConnect}
						onPress={() => download(
							'template-csv',
							'/api/imports/template?format=csv',
							'import-template.csv',
						)}
					/>
					<Button
						label={tr('Excel template', 'قالب Excel')}
						variant="secondary"
						isLoading={files.busy === 'template-xlsx'}
						isDisabled={isDisabled || !canConnect}
						onPress={() => download(
							'template-xlsx',
							'/api/imports/template?format=xlsx',
							'import-template.xlsx',
						)}
					/>
				</Row>
			</Card>

			<Card>
				<AppText variant="heading">{tr('Import transactions', 'استيراد العمليات')}</AppText>
				{writable.length === 0 ? (
					f.isSyncing ? <Loading /> : (
						<StateMessage
							title={tr('No writable wallets', 'لا توجد محافظ قابلة للتعديل')}
							description={tr(
								'You need owner or editor access to import transactions.',
								'تحتاج إلى صلاحية المالك أو المحرر لاستيراد العمليات.',
							)}
							actionLabel={tr('Go to wallets', 'الانتقال إلى المحافظ')}
							onAction={() => f.navigate('accounts')}
						/>
					)
				) : (
					<View
						pointerEvents={isDisabled ? 'none' : 'auto'}
						style={{ gap: 12 }}
					>
						<Select
							label={tr('Destination wallet', 'المحفظة المستهدفة')}
							focusRequest={invalid} error={invalid?.key === 'wallet' ? invalid.message : undefined}
							value={walletId}
							required
							options={writable.map((w) => ({
								value: w.id,
								label: `${w.name} (${w.currency})`,
							}))}
							onChange={(value) => {
								if (isDisabled) return
								setInvalid(undefined)
								setWalletId(value)
								setBankId('')
								setPreview(null)
							}}
						/>
						<Select
							label={tr('Default bank account (optional)', 'الحساب البنكي الافتراضي (اختياري)')}
							focusRequest={invalid} error={invalid?.key === 'bank' ? invalid.message : undefined}
							value={bankId}
							required
							options={[
								{ value: '', label: tr('Automatic', 'تلقائي') },
								...banks.map((b) => ({ value: b.id, label: String(b.name) })),
							]}
							onChange={(value) => {
								if (isDisabled) return
								setInvalid(undefined)
								setBankId(value)
								setPreview(null)
							}}
						/>
						<AppText variant="caption" isMuted>
							{tr(
								'The default bank is used for rows without a bank. Automatic uses the first bank, or creates one if needed.',
								'يُستخدم الحساب الافتراضي للصفوف التي لا تحدد حسابًا. يستخدم الخيار التلقائي أول حساب، أو ينشئ حسابًا عند الحاجة.',
							)}
						</AppText>
						{importFile ? <AppText>{importFile.name}</AppText> : null}
						<Row>
							<Button
								label={importFile
									? tr('Choose another file', 'اختيار ملف آخر')
									: tr('Choose CSV or Excel file', 'اختيار ملف CSV أو Excel')}
								variant="secondary"
								onPress={chooseImport}
								isDisabled={isDisabled}
								isLoading={files.busy === 'pick-import'}
							/>
							{importFile ? (
								<Button
									label={tr('Remove file', 'إزالة الملف')}
									variant="ghost"
									isDisabled={isDisabled}
									onPress={() => {
										setImportFile(null)
										setPreview(null)
									}}
								/>
							) : null}
						</Row>
						{importFile ? (
							<Button
								label={tr('Preview import', 'معاينة الاستيراد')}
								onPress={showPreview}
								isLoading={files.busy === 'preview'}
								isDisabled={isDisabled || !canConnect || !wallet}
							/>
						) : null}
					</View>
				)}

				{preview ? (
					<View style={{ gap: 10 }}>
						<AppText variant="heading">{tr('Import preview', 'معاينة الاستيراد')}</AppText>
						<AppText>{tr('Valid rows', 'الصفوف الصحيحة')}: {preview.validRows}</AppText>
						{preview.validRows === 0 ? (
							<AppText isMuted>
								{tr('No valid transactions were found.', 'لم يتم العثور على عمليات صحيحة.')}
							</AppText>
						) : null}
						{preview.validRows > 500 ? (
							<ErrorText message={tr(
								'Split this file into files containing at most 500 transactions.',
								'قسّم هذا الملف إلى ملفات يحتوي كل منها على 500 عملية كحد أقصى.',
							)} />
						) : null}
						{preview.invalidRows.length > 0 ? (
							<View style={{ gap: 4 }}>
								<ErrorText message={tr(
									'Invalid rows will be skipped (showing up to 10):',
									'سيتم تخطي الصفوف غير الصحيحة (تُعرض حتى 10 صفوف):',
								)} />
								{preview.invalidRows.map((row) => (
									<AppText key={row.row} variant="caption">
										{tr('Row', 'الصف')} {row.row}: {tr(
											row.message,
											'التاريخ والنوع ومبلغ موجب حقول مطلوبة',
										)}
									</AppText>
								))}
							</View>
						) : null}
						<NameList title={tr('New bank accounts', 'حسابات بنكية جديدة')} names={preview.banksToCreate} />
						<NameList title={tr('New categories', 'تصنيفات جديدة')} names={preview.categoriesToCreate} />
						<NameList title={tr('New items', 'عناصر جديدة')} names={preview.itemsToCreate} />
						{preview.wouldUseDefaultBank ? (
							<AppText variant="caption">
								{tr('Some rows will use the default bank:', 'ستستخدم بعض الصفوف الحساب الافتراضي:')}{' '}
								{f.name(f.find('BankAccount', bankId))}
							</AppText>
						) : null}
						{preview.sampleRows.length > 0 ? (
							<AppText>{tr('Sample transactions', 'عينة من العمليات')}</AppText>
						) : null}
						{preview.sampleRows.map((row, index) => (
							<Card key={`${row.date}-${index}`}>
								<AppText>
									{labelFor(row.type, locale)} · {formatMoney(
										row.amount,
										wallet?.currency || 'SAR',
										locale,
									)}
								</AppText>
								<AppText variant="caption" isMuted>
									{[localDay(row.date), row.bank, row.category, row.item]
										.filter(Boolean).join(' · ')}
								</AppText>
								{row.note ? <AppText variant="caption">{row.note}</AppText> : null}
							</Card>
						))}
						<Button
							label={tr('Confirm import', 'تأكيد الاستيراد')}
							onPress={confirmImport}
							isLoading={files.busy === 'import'}
							isDisabled={
								isDisabled || !canConnect || !wallet ||
								preview.validRows === 0 || preview.validRows > 500
							}
						/>
					</View>
				) : null}

				{importResult ? (
					<View style={{ gap: 8 }} accessibilityLiveRegion="polite">
						<AppText variant="heading">{tr('Import result', 'نتيجة الاستيراد')}</AppText>
						<AppText>
							{tr('Imported', 'تم الاستيراد')}: {importResult.imported} / {importResult.total}
						</AppText>
						{importResult.failed > 0 ? (
							<ErrorText message={`${tr('Failed', 'فشل')}: ${importResult.failed}`} />
						) : null}
						<NameList title={tr('Created bank accounts', 'الحسابات البنكية المنشأة')} names={importResult.createdBanks} />
						<NameList title={tr('Created categories', 'التصنيفات المنشأة')} names={importResult.createdCategories} />
						<NameList title={tr('Created items', 'العناصر المنشأة')} names={importResult.createdItems} />
						{importResult.errors.map((row, index) => (
							<AppText key={`${row.row}-${index}`} variant="caption">
								{tr('Row', 'الصف')} {row.row}: {row.message}
							</AppText>
						))}
						<Button
							label={tr('View transactions', 'عرض العمليات')}
							variant="secondary"
							onPress={() => f.navigate('history')}
						/>
					</View>
				) : null}
			</Card>

			<AppText variant="heading">{tr('Export transactions', 'تصدير العمليات')}</AppText>
			<FilterControls state={filters} />
			<ExportPanel state={filters} files={files} />

			<Card>
				<AppText variant="heading">{tr('Backup and restore', 'النسخ الاحتياطي والاستعادة')}</AppText>
				<AppText isMuted>
					{tr(
						'The JSON backup contains your financial data. Store it in a safe place.',
						'تحتوي النسخة الاحتياطية بصيغة JSON على بياناتك المالية. احفظها في مكان آمن.',
					)}
				</AppText>
				<Button
					label={tr('Download and share backup', 'تنزيل النسخة الاحتياطية ومشاركتها')}
					isLoading={files.busy === 'backup'}
					isDisabled={isDisabled || !canConnect}
					onPress={() => void files.run('backup', async () => {
						files.requireOnline()
						await f.syncNow()
						files.assertUser()
						const state = await f.store?.read()
						const file = await files.download(
							'/api/backup',
							`backup-${localDay(new Date())}.json`,
						)
						if (state?.queue.length) {
							files.setNotice(tr(
								'This backup was created from server data and may not include unsynchronized changes.',
								'أُنشئت هذه النسخة من بيانات الخادم وقد لا تتضمن التغييرات غير المتزامنة.',
							))
						}
						await files.share(file)
					})}
				/>
				<AppText variant="caption" isMuted>
					{tr(
						'Restoring merges wallets, banks, categories, items, contacts, and transactions into your account. Debts, budgets, goals, recurring rules, and lists are included in backups for reference and must be recreated manually.',
						'تدمج الاستعادة المحافظ والحسابات والتصنيفات والعناصر وجهات الاتصال والعمليات مع حسابك. تتضمن النسخ الاحتياطية الديون والميزانيات والأهداف والعمليات المتكررة والقوائم للرجوع إليها، وتحتاج إلى إعادة إنشائها يدويًا.',
					)}
				</AppText>
				<Button
					label={backup
						? tr('Choose another backup', 'اختيار نسخة أخرى')
						: tr('Choose backup to restore', 'اختيار نسخة احتياطية لاستعادتها')}
					variant="secondary"
					onPress={chooseBackup}
					isDisabled={isDisabled}
					isLoading={files.busy === 'pick-backup'}
				/>
				{backup ? (
					<View style={{ gap: 8 }}>
						<AppText>{backupFile}</AppText>
						{typeof backup.exportedAt === 'string' &&
							!Number.isNaN(new Date(backup.exportedAt).getTime()) ? (
							<AppText variant="caption" isMuted>
								{tr('Backup date', 'تاريخ النسخة')}: {localDay(backup.exportedAt)}
							</AppText>
						) : null}
						<AppText>{tr('Wallets', 'المحافظ')}: {backup.accounts.length}</AppText>
						<AppText>{tr('Bank accounts', 'الحسابات البنكية')}: {backup.bankAccounts.length}</AppText>
						<AppText>{tr('Categories', 'التصنيفات')}: {backup.categories.length}</AppText>
						<AppText>{tr('Transactions', 'العمليات')}: {backup.transactions.length}</AppText>
						<Button
							label={tr('Restore and merge', 'استعادة ودمج')}
							variant="danger"
							onPress={restore}
							isLoading={files.busy === 'restore'}
							isDisabled={isDisabled || !canConnect}
						/>
						<Button
							label={tr('Cancel', 'إلغاء')}
							variant="ghost"
							isDisabled={isDisabled}
							onPress={() => {
								setBackup(null)
								setBackupFile(null)
							}}
						/>
					</View>
				) : null}
				{restoreResult ? (
					<View style={{ gap: 4 }} accessibilityLiveRegion="polite">
						<AppText variant="heading">{tr('Restore result', 'نتيجة الاستعادة')}</AppText>
						<AppText>
							{tr('Restored transactions', 'العمليات المستعادة')}: {restoreResult.importedTransactions} / {restoreResult.totalTransactions}
						</AppText>
						{restoreResult.failedTransactions > 0 ? (
							<ErrorText message={`${tr('Failed transactions', 'العمليات الفاشلة')}: ${restoreResult.failedTransactions}`} />
						) : null}
						<AppText>{tr('New wallets', 'محافظ جديدة')}: {restoreResult.createdAccounts}</AppText>
						<AppText>{tr('New bank accounts', 'حسابات بنكية جديدة')}: {restoreResult.createdBanks}</AppText>
						<AppText>{tr('New categories', 'تصنيفات جديدة')}: {restoreResult.createdCategories}</AppText>
						<AppText>{tr('New items', 'عناصر جديدة')}: {restoreResult.createdItems}</AppText>
						<AppText>{tr('New contacts', 'جهات اتصال جديدة')}: {restoreResult.createdContacts}</AppText>
					</View>
				) : null}
			</Card>
			<SavedFiles files={files} />
		</Screen>
	)
}

/** Manages imports, exports, backups, and restores for the signed-in account. */
export function DataScreen () {
	const { user } = useApp()
	return <DataContent key={user?.id || 'signed-out'} />
}
