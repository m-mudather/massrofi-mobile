export type Locale = 'ar' | 'en'
export type Direction = 'rtl' | 'ltr'

export const en = {
	appName: 'Masareefi',
	tagline: 'Track your spending clearly',
	description:
		'Manage your wallets, budgets, and transactions in Arabic and English.',
	language: 'Language',
	arabic: 'العربية',
	english: 'English',
	appearance: 'Appearance',
	light: 'Light mode',
	dark: 'Dark mode',
	system: 'Use device theme',
	loading: 'Loading…',
	retry: 'Retry',
	close: 'Close',
	cancel: 'Cancel',
	confirm: 'Confirm',
	showPassword: 'Show password',
	hidePassword: 'Hide password',
	offline: 'You are offline',
	online: 'You are connected',
	privacy: 'Privacy policy',
	terms: 'Terms of use',
	linkError: 'Could not open the link. Check your connection and try again.',
	saveError: 'Could not save your preference on this device.',
	back: 'Back',
	errorTitle: 'Something went wrong',
	errorBody: 'Please try opening the app again.',
}

export type TranslationKey = keyof typeof en

export const ar: Record<TranslationKey, string> = {
	appName: 'مصاريفي',
	tagline: 'تابع مصروفاتك بوضوح',
	description: 'أدر محافظك وميزانياتك وعملياتك المالية بالعربية والإنجليزية.',
	language: 'اللغة',
	arabic: 'العربية',
	english: 'English',
	appearance: 'المظهر',
	light: 'الوضع الفاتح',
	dark: 'الوضع الداكن',
	system: 'استخدام مظهر الجهاز',
	loading: 'جارٍ التحميل…',
	retry: 'إعادة المحاولة',
	close: 'إغلاق',
	cancel: 'إلغاء',
	confirm: 'تأكيد',
	showPassword: 'إظهار كلمة المرور',
	hidePassword: 'إخفاء كلمة المرور',
	offline: 'أنت غير متصل بالإنترنت',
	online: 'أنت متصل بالإنترنت',
	privacy: 'سياسة الخصوصية',
	terms: 'شروط الاستخدام',
	linkError: 'تعذّر فتح الرابط. تحقق من اتصالك وحاول مرة أخرى.',
	saveError: 'تعذّر حفظ تفضيلاتك على هذا الجهاز.',
	back: 'رجوع',
	errorTitle: 'حدث خطأ ما',
	errorBody: 'يرجى محاولة فتح التطبيق مرة أخرى.',
}

export const translations = { ar, en }

/** Returns true when the value is a supported language. */
export function isLocale (value: unknown): value is Locale {
	return value === 'ar' || value === 'en'
}

/** Chooses the saved language, then the device language, then Arabic. */
export function resolveLocale (
	saved: unknown,
	device?: string | null,
): Locale {
	if (isLocale(saved)) {
		return saved
	}
	if (isLocale(device)) {
		return device
	}
	return 'ar'
}

/** Returns the layout direction for a language. */
export function getDirection (locale: Locale): Direction {
	return locale === 'ar' ? 'rtl' : 'ltr'
}

/** Isolates numeric content so mixed-direction text keeps its order. */
export function isolateLtr (value: string): string {
	return `\u2066${value}\u2069`
}
