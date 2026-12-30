import Ionicons from '@expo/vector-icons/Ionicons'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
	Alert,
	Platform,
	Pressable,
	ScrollView,
	Switch,
	View,
} from 'react-native'
import { api } from '../api/client'
import { useApp } from '../auth/app-context'
import { useI18n } from '../i18n/i18n-context'
import { useText } from '../i18n/use-text'
import { normalizeNumber, parseAmount } from '../lib/money'
import type { Data, Entity } from '../sync/types'
import {
	AppText,
	Button,
	Card,
	Dialog,
	Field,
	Loading,
	StateMessage,
} from './primitives'
import { useAppTheme } from './theme-context'

export interface Option {
	value: string
	label: string
}

export interface FormField {
	key: string
	label: string
	type?:
		| 'text'
		| 'multiline'
		| 'money'
		| 'number'
		| 'date'
		| 'select'
		| 'multi'
		| 'boolean'
		| 'password'
		| 'email'
	required?: boolean
	options?: Option[]
	allowZero?: boolean
	allowNegative?: boolean
	json?: boolean
	hint?: string
	hidden?: (values: Record<string, any>) => boolean
}

/** Returns today's date in the device's local time zone. */
export function today (): string {
	const d = new Date()
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Formats a date for display. */
export function displayDate (value?: string | null): string {
	if (!value) return ''
	return String(value).slice(0, 10)
}

/** Parses a JSON array stored by the existing API. */
export function parseList (value: unknown): string[] {
	if (Array.isArray(value)) return value.map(String)
	if (typeof value !== 'string' || !value) return []
	try {
		const parsed = JSON.parse(value)
		return Array.isArray(parsed) ? parsed.map(String) : []
	} catch {
		return []
	}
}

/** Asks the user to confirm a destructive action. */
export function confirmAction (
	title: string,
	message: string,
	confirmLabel: string,
	cancelLabel: string,
): Promise<boolean> {
	if (Platform.OS === 'web') {
		return Promise.resolve(globalThis.confirm?.(`${title}\n${message}`) ?? false)
	}
	return new Promise((resolve) => {
		Alert.alert(
			title,
			message,
			[
				{ text: cancelLabel, style: 'cancel', onPress: () => resolve(false) },
				{ text: confirmLabel, style: 'destructive', onPress: () => resolve(true) },
			],
			{ cancelable: true, onDismiss: () => resolve(false) },
		)
	})
}

/** Extracts a readable error message. */
export function errorMessage (err: unknown): string {
	return err instanceof Error ? err.message : String(err)
}

/** Displays a wrapping row of controls. */
export function Row ({ children }: { children: React.ReactNode }) {
	return (
		<View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
			{children}
		</View>
	)
}

interface SelectProps {
	label: string
	value: string
	options: Option[]
	onChange: (value: string) => void
	required?: boolean
	error?: string
	emptyLabel?: string
}

/** Lets the user choose one option from an accessible dialog. */
export function Select ({
	label,
	value,
	options,
	onChange,
	required = false,
	error,
	emptyLabel,
}: SelectProps) {
	const [isOpen, setIsOpen] = useState(false)
	const [search, setSearch] = useState('')
	const { colors } = useAppTheme()
	const tr = useText()
	const renderOption = (id: string, title: string) => {
		const active = value === id
		return (
			<Pressable key={id} accessibilityRole="radio" accessibilityState={{ checked: active }}
				onPress={() => choose(id)}
				style={({ pressed }) => ({
					flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 50,
					paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12,
					backgroundColor: active || pressed ? colors.primarySoft : 'transparent',
				})}>
				<AppText style={{ flex: 1, color: active ? colors.primaryInk : colors.text }}>{title}</AppText>
				<Ionicons name={active ? 'checkmark-circle' : 'ellipse-outline'} size={21} color={active ? colors.primary : colors.muted} />
			</Pressable>
		)
	}
	const selected = options.find((o) => o.value === value)
	const filtered = options.filter((o) =>
		o.label.toLowerCase().includes(search.toLowerCase()),
	)
	const choose = (next: string) => {
		onChange(next)
		setIsOpen(false)
		setSearch('')
	}
	return (
		<View style={{ gap: 6 }}>
			<AppText style={{ fontSize: 15 }}>{label}</AppText>
			<Pressable
				accessibilityRole="button"
				accessibilityLabel={`${label}: ${selected?.label || emptyLabel || tr('None', 'لا يوجد')}`}
				onPress={() => setIsOpen(true)}
				style={{
					minHeight: 48,
					borderWidth: 1,
					borderColor: error ? colors.danger : colors.border,
					borderRadius: 15,
					padding: 12,
					backgroundColor: colors.surface,
					flexDirection: 'row', alignItems: 'center', gap: 10,
				}}
			>
				<AppText style={{ flex: 1 }} isMuted={!selected}>{selected?.label || emptyLabel || tr('Select…', 'اختر…')}</AppText>
				<Ionicons name="chevron-down" size={19} color={colors.muted} />
			</Pressable>
			{error ? <AppText variant="caption" style={{ color: colors.danger }}>{error}</AppText> : null}
			<Dialog isVisible={isOpen} title={label} onClose={() => setIsOpen(false)}>
				{options.length > 7 ? (
					<Field label={tr('Search', 'بحث')} value={search} onChangeText={setSearch} />
				) : null}
				<ScrollView style={{ maxHeight: 360 }} keyboardShouldPersistTaps="handled">
					{!required ? renderOption('', emptyLabel || tr('None', 'لا يوجد')) : null}
					{filtered.map(option => renderOption(option.value, option.label))}
					{search && !filtered.length ? (
						<AppText isMuted>{tr('No matches', 'لا توجد نتائج مطابقة')}</AppText>
					) : null}
				</ScrollView>
			</Dialog>
		</View>
	)
}

interface FormProps {
	fields: FormField[]
	initial?: Record<string, any>
	onSubmit: (
		values: Record<string, any>,
		changed: Record<string, any>,
		isSecondary?: boolean,
	) => Promise<void>
	submitLabel?: string
	onCancel?: () => void
	currency?: string | ((values: Record<string, any>) => string)
	children?: React.ReactNode
	onValuesChange?: (values: Record<string, any>) => void
	externalValues?: Record<string, any>
	secondarySubmitLabel?: string
}

/** Renders and validates a form while preserving input after submission errors. */
export function Form ({
	fields,
	initial = {},
	onSubmit,
	submitLabel,
	onCancel,
	currency = 'SAR',
	children,
	onValuesChange,
	externalValues,
	secondarySubmitLabel,
}: FormProps) {
	const tr = useText()
	const { colors } = useAppTheme()
	const [values, setValues] = useState<Record<string, any>>(() => {
		const result: Record<string, any> = {}
		for (const field of fields) {
			const value = initial[field.key]
			if (field.type === 'multi') result[field.key] = parseList(value)
			else if (field.type === 'boolean') result[field.key] = Boolean(value)
			else if (field.type === 'date') result[field.key] = displayDate(value)
			else result[field.key] = value === null || value === undefined ? '' : String(value)
		}
		return result
	})
	const [errors, setErrors] = useState<Record<string, string>>({})
	const [error, setError] = useState<string | null>(null)
	const [isSaving, setIsSaving] = useState(false)
	const savingRef = useRef(false)

	useEffect(() => {
		if (externalValues) {
			setValues((current) => {
				const next = { ...current }
				for (const [key, value] of Object.entries(externalValues)) {
					next[key] = value === null || value === undefined ? '' : value
				}
				return next
			})
		}
	}, [externalValues])

	const setValue = (key: string, value: any) => {
		setValues((current) => {
			const next = { ...current, [key]: value }
			onValuesChange?.(next)
			return next
		})
	}

	const handleSubmit = async (isSecondary = false) => {
		if (savingRef.current) return
		const output: Record<string, any> = {}
		const nextErrors: Record<string, string> = {}
		const code = typeof currency === 'function' ? currency(values) : currency
		for (const field of fields) {
			if (field.hidden?.(values)) continue
			const raw = values[field.key]
			const empty = raw === '' || raw === null || raw === undefined
			if (field.required && (empty || (typeof raw === 'string' && !raw.trim()))) {
				nextErrors[field.key] = tr('This field is required', 'هذا الحقل مطلوب')
				continue
			}
			if (field.type === 'boolean') {
				output[field.key] = Boolean(raw)
			} else if (field.type === 'multi') {
				output[field.key] = field.json ? JSON.stringify(raw || []) : raw || []
			} else if (empty) {
				output[field.key] = null
			} else if (field.type === 'money') {
				try {
					output[field.key] = parseAmount(String(raw), code, {
						allowZero: field.allowZero,
						allowNegative: field.allowNegative,
					})
				} catch {
					nextErrors[field.key] = tr(
						'Enter a valid amount with the currency’s decimal precision',
						'أدخل مبلغًا صحيحًا حسب عدد الكسور العشرية للعملة',
					)
				}
			} else if (field.type === 'number') {
				const number = Number(normalizeNumber(String(raw)))
				if (!Number.isFinite(number)) {
					nextErrors[field.key] = tr('Enter a valid number', 'أدخل رقمًا صحيحًا')
				} else output[field.key] = number
			} else if (field.type === 'date') {
				const text = normalizeNumber(String(raw))
				const date = new Date(`${text}T12:00:00`)
				if (
					!/^\d{4}-\d{2}-\d{2}$/.test(text) ||
					Number.isNaN(date.getTime()) ||
					`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}` !== text
				) {
					nextErrors[field.key] = tr('Use a valid date: YYYY-MM-DD', 'أدخل تاريخًا صحيحًا: YYYY-MM-DD')
				} else {
					output[field.key] =
						initial[field.key] && displayDate(initial[field.key]) === text
							? initial[field.key]
							: date.toISOString()
				}
			} else {
				output[field.key] = field.type === 'password' ? String(raw) : String(raw).trim()
			}
		}
		setErrors(nextErrors)
		if (Object.keys(nextErrors).length) return
		const changed: Record<string, any> = {}
		for (const [key, value] of Object.entries(output)) {
			const before = initial[key]
			const field = fields.find((f) => f.key === key)
			let normalizedBefore = before ?? null
			if (field?.type === 'multi') {
				normalizedBefore = field.json ? JSON.stringify(parseList(before)) : parseList(before)
			}
			if (field?.type === 'boolean') normalizedBefore = Boolean(before)
			if (normalizedBefore === '' && value === null) continue
			if (JSON.stringify(normalizedBefore) !== JSON.stringify(value)) {
				changed[key] = value
			}
		}
		savingRef.current = true
		setIsSaving(true)
		setError(null)
		try {
			await onSubmit(output, changed, isSecondary)
			if (isSecondary) {
				const cleared = { amount: '', note: '', repeatFrequency: '' }
				setValues((current) => {
					const next = { ...current }
					for (const [key, value] of Object.entries(cleared)) {
						if (key in next) next[key] = value
					}
					return next
				})
			}
		} catch (err) {
			setError(errorMessage(err))
		} finally {
			savingRef.current = false
			setIsSaving(false)
		}
	}

	return (
		<View style={{ gap: 14 }}>
			{fields.map((field) => {
				if (field.hidden?.(values)) return null
				const label = field.required ? `${field.label} *` : field.label
				if (field.type === 'select') {
					return (
						<Select
							key={field.key}
							label={label}
							value={String(values[field.key] ?? '')}
							options={field.options || []}
							required={field.required}
							error={errors[field.key]}
							onChange={(value) => setValue(field.key, value)}
						/>
					)
				}
				if (field.type === 'multi') {
					const selected: string[] = values[field.key] || []
					return (
						<View key={field.key} style={{ gap: 6 }}>
							<AppText>{label}</AppText>
							<Row>
								{(field.options || []).map((option) => {
									const isSelected = selected.includes(option.value)
									return (
										<Button
											key={option.value}
											label={option.label}
											variant={isSelected ? 'secondary' : 'ghost'}
											isSelected={isSelected}
											onPress={() => setValue(
												field.key,
												isSelected
													? selected.filter((v) => v !== option.value)
													: [...selected, option.value],
											)}
										/>
									)
								})}
							</Row>
						</View>
					)
				}
				if (field.type === 'boolean') {
					return (
						<View key={field.key} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
							<AppText style={{ flex: 1 }}>{label}</AppText>
							<Switch
								accessibilityLabel={label}
								value={Boolean(values[field.key])}
								onValueChange={(value) => setValue(field.key, value)}
							/>
						</View>
					)
				}
				return (
					<Field
						key={field.key}
						label={label}
						value={String(values[field.key] ?? '')}
						onChangeText={(value) => setValue(field.key, value)}
						error={errors[field.key]}
						hint={field.hint}
						multiline={field.type === 'multiline'}
						secureTextEntry={field.type === 'password'}
						isLtr={['money', 'number', 'date', 'email', 'password'].includes(field.type || '')}
						keyboardType={
							field.type === 'money' || field.type === 'number'
								? 'numbers-and-punctuation'
								: field.type === 'email'
									? 'email-address'
									: 'default'
						}
						autoCapitalize={field.type === 'email' || field.type === 'password' ? 'none' : 'sentences'}
						placeholder={field.type === 'date' ? 'YYYY-MM-DD' : undefined}
					/>
				)
			})}
			{children}
			{error ? (
				<AppText accessibilityRole="alert" style={{ color: colors.danger }}>{error}</AppText>
			) : null}
			<Button
				label={submitLabel || tr('Save', 'حفظ')}
				onPress={() => void handleSubmit(false)}
				isLoading={isSaving}
			/>
			{secondarySubmitLabel ? (
				<Button
					label={secondarySubmitLabel}
					variant="secondary"
					onPress={() => void handleSubmit(true)}
					isDisabled={isSaving}
				/>
			) : null}
			{onCancel ? (
				<Button label={tr('Cancel', 'إلغاء')} variant="ghost" onPress={onCancel} />
			) : null}
		</View>
	)
}

/** Provides localized names, currency lookup, and permission checks. */
export function useFinance () {
	const app = useApp()
	const { locale } = useI18n()
	const { records } = app.view

	const find = useCallback(
		(entity: Entity, id?: string | null): Data | undefined =>
			id ? records[entity].find((r) => r.id === id) : undefined,
		[records],
	)
	const name = useCallback(
		(record?: Data | null): string => {
			if (!record) return ''
			if (record.nameAr !== undefined || record.nameEn !== undefined) {
				return locale === 'ar'
					? record.nameAr || record.nameEn || ''
					: record.nameEn || record.nameAr || ''
			}
			return record.name || record.title || ''
		},
		[locale],
	)
	const currency = useCallback(
		(accountId?: string | null): string =>
			find('Account', accountId)?.currency || 'SAR',
		[find],
	)
	const canWrite = useCallback(
		(accountId?: string | null): boolean => {
			if (!accountId) return true
			const account = find('Account', accountId)
			return Boolean(account && account.accessRole !== 'VIEWER')
		},
		[find],
	)
	return { ...app, records, find, name, currency, canWrite }
}

/** Displays the synchronization state of a local record. */
export function SyncBadge ({ record }: { record: Data }) {
	const tr = useText()
	const { navigate } = useApp()
	if (!record._syncStatus) return null
	const labels: Record<string, string> = {
		pending: tr('Pending sync', 'بانتظار المزامنة'),
		applied: tr('Syncing', 'جارٍ المزامنة'),
		conflict: tr('Conflict — review', 'تعارض — مراجعة'),
		rejected: tr('Rejected', 'مرفوض'),
	}
	return (
		<Pressable accessibilityRole="button" onPress={() => navigate('sync')}>
			<AppText variant="caption" isMuted>
				{labels[record._syncStatus] || record._syncStatus}
			</AppText>
		</Pressable>
	)
}

/** Loads server data and retains the last successful response in encrypted storage. */
export function useRemote<T = any> (path: string | null) {
	const { store, isOnline } = useApp()
	const [data, setData] = useState<T | null>(null)
	const [error, setError] = useState<string | null>(null)
	const [isLoading, setIsLoading] = useState(Boolean(path))
	const [revision, setRevision] = useState(0)

	useEffect(() => {
		let active = true
		setData(null)
		setError(null)
		if (!path || !store) {
			setIsLoading(false)
			return
		}
		setIsLoading(true)
		void (async () => {
			try {
				const cached = await store.getCache<T>(`remote:${path}`)
				if (active && cached !== null) setData(cached)
				const result = await api<T>(path)
				await store.setCache(`remote:${path}`, result)
				if (active) setData(result)
			} catch (err) {
				if (active) {
					if (err instanceof Error && 'status' in err && [403, 404].includes(Number((err as any).status))) {
						setData(null)
						await store.setCache(`remote:${path}`, null).catch(() => undefined)
					}
					setError(errorMessage(err))
				}
			} finally {
				if (active) setIsLoading(false)
			}
		})()
		return () => {
			active = false
		}
	}, [path, store, revision, isOnline])

	const reload = useCallback(() => setRevision((r) => r + 1), [])
	return { data, error, isLoading, reload }
}

/** Displays loading and error states for a remote resource. */
export function RemoteState ({
	isLoading,
	error,
	hasData,
	onRetry,
}: {
	isLoading: boolean
	error: string | null
	hasData: boolean
	onRetry: () => void
}) {
	const tr = useText()
	if (error) {
		return (
			<StateMessage
				title={hasData ? tr('Showing saved data', 'يتم عرض البيانات المحفوظة') : tr('Could not load data', 'تعذر تحميل البيانات')}
				description={error}
				actionLabel={tr('Retry', 'إعادة المحاولة')}
				onAction={onRetry}
			/>
		)
	}
	if (isLoading && !hasData) return <Card><Loading /></Card>
	return null
}
