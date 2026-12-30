import { useState } from 'react'
import { Linking, Switch, View } from 'react-native'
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
	const entries: [string, string][] = [
		['budgets', tr('Budgets', 'الميزانيات')],
		['debts', tr('Debts', 'الديون')],
		['goals', tr('Savings goals', 'أهداف الادخار')],
		['recurring', tr('Recurring transactions', 'العمليات المتكررة')],
		['categories', tr('Categories', 'التصنيفات')],
		['lists', tr('Shopping lists', 'قوائم التسوق')],
		['analytics', tr('Reports', 'التقارير')],
		['assistant', tr('Assistant', 'المساعد')],
		['sharing', tr('Sharing', 'المشاركة')],
		['data', tr('Import, export, and backup', 'الاستيراد والتصدير والنسخ الاحتياطي')],
		['notifications', tr('Notifications', 'الإشعارات')],
		['pro', tr('Subscriptions', 'الاشتراكات')],
		['referrals', tr('Referrals', 'الإحالات')],
		['feedback', tr('Feedback', 'الملاحظات')],
		['sync', tr('Synchronization', 'المزامنة')],
		['profile', tr('Profile', 'الملف الشخصي')],
		['settings', tr('Settings', 'الإعدادات')],
	]
	return (
		<Screen title={tr('More', 'المزيد')} onBack={app.goBack}>
			<Card>
				<AppText variant="heading">{app.user?.name || app.user?.email}</AppText>
				<AppText isMuted>{app.user?.email}</AppText>
			</Card>
			{entries.map(([route, label]) => (
				<Button key={route} label={label} variant="secondary" onPress={() => app.navigate(route)} />
			))}
		</Screen>
	)
}
