import Ionicons from '@expo/vector-icons/Ionicons'
import { useState } from 'react'
import { Linking, Pressable, Switch, View } from 'react-native'
import { api } from '../api/client'
import { useApp } from '../auth/app-context'
import { useDevice } from '../features/device/device-context'
import { useI18n } from '../i18n/i18n-context'
import { useText } from '../i18n/use-text'
import { env } from '../lib/env'
import { confirmAction, errorMessage, Row } from '../ui/forms'
import { AppText, Button, Card, Screen } from '../ui/primitives'
import { useAppTheme, type ThemePreference } from '../ui/theme-context'

/** Displays device, language, appearance, and privacy settings. */
export function SettingsScreen () {
	const app = useApp()
	const device = useDevice()
	const tr = useText()
	const { locale, setLocale } = useI18n()
	const theme = useAppTheme()
	const [error, setError] = useState<string | null>(null)

	const run = async (action: () => Promise<unknown>) => {
		setError(null)
		try {
			await action()
		} catch (err) {
			setError(errorMessage(err))
		}
	}

	const toggle = (
		label: string,
		value: boolean,
		onChange: (value: boolean) => void,
		hint?: string,
	) => (
		<View style={{ gap: 4 }}>
			<View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
				<AppText style={{ flex: 1 }}>{label}</AppText>
				<Switch accessibilityLabel={label} value={value} onValueChange={onChange} />
			</View>
			{hint ? <AppText variant="caption" isMuted>{hint}</AppText> : null}
		</View>
	)

	const changeLanguage = (next: 'ar' | 'en') => {
		setLocale(next)
		void api('/auth/me', { method: 'PATCH', json: { locale: next } })
			.then(() => app.refreshUser())
			.catch(() => undefined)
	}

	const handleLogout = async () => {
		const pending = app.view.queue.length
		const ok = await confirmAction(
			tr('Sign out?', 'تسجيل الخروج؟'),
			pending
				? tr(
						`${pending} changes have not synchronized and will be deleted from this device.`,
						`يوجد ${pending} من التغييرات غير المتزامنة وسيتم حذفها من هذا الجهاز.`,
					)
				: tr('Local data will be removed from this device.', 'سيتم حذف البيانات المحلية من هذا الجهاز.'),
			tr('Sign out', 'تسجيل الخروج'),
			tr('Cancel', 'إلغاء'),
		)
		if (ok) await run(app.logout)
	}

	return (
		<Screen title={tr('Settings', 'الإعدادات')} onBack={app.goBack}>
			<Card>
				<AppText variant="heading">{tr('Language', 'اللغة')}</AppText>
				<Row>
					<Button label="العربية" variant={locale === 'ar' ? 'secondary' : 'ghost'} isSelected={locale === 'ar'} onPress={() => changeLanguage('ar')} />
					<Button label="English" variant={locale === 'en' ? 'secondary' : 'ghost'} isSelected={locale === 'en'} onPress={() => changeLanguage('en')} />
				</Row>
			</Card>
			<Card>
				<AppText variant="heading">{tr('Appearance', 'المظهر')}</AppText>
				<Row>
					{([
						['system', tr('System', 'النظام')],
						['light', tr('Light', 'فاتح')],
						['dark', tr('Dark', 'داكن')],
					] as [ThemePreference, string][]).map(([value, label]) => (
						<Button
							key={value}
							label={label}
							variant={theme.preference === value ? 'secondary' : 'ghost'}
							isSelected={theme.preference === value}
							onPress={() => theme.setPreference(value)}
						/>
					))}
				</Row>
			</Card>
			<Card>
				<AppText variant="heading">{tr('Privacy and reminders', 'الخصوصية والتذكيرات')}</AppText>
				{toggle(
					tr('Lock app', 'قفل التطبيق'),
					device.preferences.lock,
					(value) => void run(() => device.setLock(value)),
					tr('Use biometrics or your device screen lock.', 'استخدم البصمة أو قفل شاشة الجهاز.'),
				)}
				{toggle(
					tr('Financial reminders', 'تذكيرات مالية'),
					device.preferences.reminders,
					(value) => void run(async () => {
						const ok = await device.setReminders(value)
						if (!ok) {
							throw new Error(tr(
								'Notifications are disabled. You can allow them in your device settings.',
								'الإشعارات معطّلة. يمكنك السماح بها من إعدادات جهازك.',
							))
						}
					}),
					tr('Reminders for budgets, debts, and recurring transactions.', 'تذكيرات الميزانيات والديون والعمليات المتكررة.'),
				)}
				{toggle(
					tr('Show amounts in home-screen widgets', 'عرض المبالغ في أدوات الشاشة الرئيسية'),
					device.preferences.showWidgetAmounts,
					(value) => void run(() => device.setShowWidgetAmounts(value)),
					tr('Other people may see amounts displayed on your home screen.', 'قد يرى الآخرون المبالغ المعروضة على شاشتك الرئيسية.'),
				)}
				{error ? <AppText accessibilityRole="alert" style={{ color: theme.colors.danger }}>{error}</AppText> : null}
			</Card>
			<Card>
				<Button label={tr('Privacy policy', 'سياسة الخصوصية')} variant="ghost" onPress={() => void Linking.openURL(`${env.webUrl}/${locale}/privacy`)} />
				<Button label={tr('Terms of service', 'شروط الخدمة')} variant="ghost" onPress={() => void Linking.openURL(`${env.webUrl}/${locale}/terms`)} />
				<Button label={tr('Refund policy', 'سياسة الاسترداد')} variant="ghost" onPress={() => void Linking.openURL(`${env.webUrl}/${locale}/refund`)} />
				<Button label={tr('Delete account', 'حذف الحساب')} variant="ghost" onPress={() => app.navigate('profile')} />
			</Card>
			<Button label={tr('Sign out', 'تسجيل الخروج')} variant="danger" onPress={() => void handleLogout()} />
			<AppText variant="caption" isMuted isCentered>Masareefi 1.0.0</AppText>
		</Screen>
	)
}

/** Lists all secondary application features. */
export function MoreScreen () {
	const app = useApp()
	const tr = useText()
	const { colors } = useAppTheme()
	const { isRtl } = useI18n()
	const groups = [
		{ label: tr('Planning', 'التخطيط المالي'), start: 0, end: 6 },
		{ label: tr('Tools', 'الأدوات والمشاركة'), start: 6, end: 10 },
		{ label: tr('Account and support', 'الحساب والدعم'), start: 10, end: 17 },
	]
	const entries: [string, React.ComponentProps<typeof Ionicons>['name'], string][] = [
		['budgets', 'pie-chart-outline', tr('Budgets', 'الميزانيات')],
		['debts', 'card-outline', tr('Debts', 'الديون')],
		['goals', 'flag-outline', tr('Savings goals', 'أهداف الادخار')],
		['recurring', 'repeat-outline', tr('Recurring transactions', 'العمليات المتكررة')],
		['categories', 'pricetags-outline', tr('Categories', 'التصنيفات')],
		['lists', 'cart-outline', tr('Shopping lists', 'قوائم التسوق')],
		['analytics', 'stats-chart-outline', tr('Reports', 'التقارير')],
		['assistant', 'sparkles-outline', tr('Assistant', 'المساعد')],
		['sharing', 'people-outline', tr('Sharing', 'المشاركة')],
		['data', 'cloud-download-outline', tr('Import, export, and backup', 'الاستيراد والتصدير والنسخ الاحتياطي')],
		['notifications', 'notifications-outline', tr('Notifications', 'الإشعارات')],
		['pro', 'diamond-outline', tr('Subscriptions', 'الاشتراكات')],
		['referrals', 'gift-outline', tr('Referrals', 'الإحالات')],
		['feedback', 'chatbubble-outline', tr('Feedback', 'الملاحظات')],
		['sync', 'sync-outline', tr('Synchronization', 'المزامنة')],
		['profile', 'person-outline', tr('Profile', 'الملف الشخصي')],
		['settings', 'settings-outline', tr('Settings', 'الإعدادات')],
	]
	return (
		<Screen title={tr('More', 'المزيد')} onBack={app.goBack}>
			<Card>
				<AppText variant="heading">{app.user?.name || app.user?.email}</AppText>
				<AppText isMuted>{app.user?.email}</AppText>
			</Card>
			{groups.map(group => (
				<View key={group.label} style={{ gap: 6 }}>
					<AppText variant="caption" isMuted>{group.label}</AppText>
					<Card style={{ gap: 0, paddingVertical: 2 }}>
						{entries.slice(group.start, group.end).map(([route, glyph, label], index) => (
							<Pressable key={route} accessibilityRole="button" onPress={() => app.navigate(route)}
								style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', minHeight: 56,
									gap: 12, borderTopWidth: index ? 0.5 : 0, borderColor: colors.border, opacity: pressed ? 0.6 : 1 })}>
								<Ionicons name={glyph} size={22} color={colors.primary} />
								<AppText style={{ flex: 1 }}>{label}</AppText>
								<Ionicons name={isRtl ? 'chevron-back' : 'chevron-forward'} size={18} color={colors.muted} />
							</Pressable>
						))}
					</Card>
				</View>
			))}
		</Screen>
	)
}
