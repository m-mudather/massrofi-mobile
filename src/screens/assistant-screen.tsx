import { useEffect, useRef, useState, type ComponentRef } from 'react'
import { ActivityIndicator, ScrollView, View } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { ApiError, getSession } from '../api/client'
import { useApp } from '../auth/app-context'
import { isAtCap, type AiUsage } from '../features/reports/analytics'
import { streamChat, type ChatTurn } from '../features/reports/chat-stream'
import { useI18n } from '../i18n/i18n-context'
import { useText } from '../i18n/use-text'
import { confirmAction, errorMessage, Row, Select, useFinance, useRemote } from '../ui/forms'
import { AppText, Button, Card, Field, Loading, Screen, StateMessage } from '../ui/primitives'
import { useAppTheme } from '../ui/theme-context'

interface Exchange {
	question: string
	answer: string
	tools: string[]
	status: 'streaming' | 'stopped' | 'error'
}

function AssistantContent () {
	const f = useFinance()
	const tr = useText()
	const { locale } = useI18n()
	const { colors } = useAppTheme()
	const [turns, setTurns] = useState<ChatTurn[]>([])
	const [exchange, setExchange] = useState<Exchange | null>(null)
	const [draft, setDraft] = useState(() =>
		typeof f.route.params?.prompt === 'string'
			? f.route.params.prompt.slice(0, 4000)
			: '',
	)
	const [error, setError] = useState<string | null>(null)
	const [errorStatus, setErrorStatus] = useState<number | null>(null)
	const [isUsingTool, setIsUsingTool] = useState(false)
	const [walletId, setWalletId] = useState(() => {
		if (f.walletId) return f.walletId
		const wallets = f.records.Account.filter((w) => !w.isArchived)
		const currencies = new Set(wallets.map((w) => w.currency))
		return currencies.size > 1 ? wallets[0]?.id || '' : ''
	})
	const controllerRef = useRef<AbortController | null>(null)
	const mounted = useRef(true)
	const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null)
	const isAiDisabled = f.user?.aiFeaturesEnabled === false
	const usage = useRemote<AiUsage>(
		f.user && !isAiDisabled ? '/auth/me/ai-usage' : null,
	)
	const isStreaming = exchange?.status === 'streaming'
	const isCapped = errorStatus === 402 || isAtCap(usage.data, 'chat')
	const wallet = f.find('Account', walletId)
	const isWalletMissing = Boolean(walletId && !wallet)

	useEffect(() => {
		mounted.current = true
		return () => {
			mounted.current = false
			controllerRef.current?.abort()
			controllerRef.current = null
		}
	}, [])

	useEffect(() => {
		const timer = setTimeout(() => {
			scrollRef.current?.scrollToEnd({ animated: false })
		}, 50)
		return () => clearTimeout(timer)
	}, [turns, exchange, error])

	const toolName = (name: string) => {
		const names: Record<string, [string, string]> = {
			get_summary: ['Checking financial summary', 'جارٍ مراجعة الملخص المالي'],
			spend_by_category: ['Checking spending by category', 'جارٍ مراجعة المصروفات حسب التصنيف'],
			spending_trend: ['Checking spending trends', 'جارٍ مراجعة اتجاهات الإنفاق'],
			top_transactions: ['Checking top transactions', 'جارٍ مراجعة أكبر العمليات'],
			get_insights: ['Checking insights', 'جارٍ مراجعة الرؤى'],
			list_budgets: ['Checking budgets', 'جارٍ مراجعة الميزانيات'],
			list_debts: ['Checking debts', 'جارٍ مراجعة الديون'],
			list_savings_goals: ['Checking savings goals', 'جارٍ مراجعة أهداف الادخار'],
		}
		const pair = names[name]
		return pair ? tr(pair[0], pair[1]) : tr('Checking your data', 'جارٍ مراجعة بياناتك')
	}

	const send = async (text: string) => {
		const question = text.trim()
		if (!question || controllerRef.current) return
		if (question.length > 4000) {
			setDraft(text)
			setError(tr('Messages are limited to 4,000 characters.', 'الحد الأقصى للرسالة 4000 حرف.'))
			return
		}
		if (!f.isOnline) {
			setDraft(text)
			setError(tr(
				'Connect to the internet to use the assistant.',
				'اتصل بالإنترنت لاستخدام المساعد.',
			))
			return
		}
		if (!f.user || isAiDisabled) return
		if (isWalletMissing) {
			setDraft(text)
			setError(tr(
				'The selected wallet is no longer available. Choose another wallet.',
				'المحفظة المحددة لم تعد متاحة. اختر محفظة أخرى.',
			))
			return
		}
		if (f.isSessionExpired) {
			setDraft(text)
			setError(tr('Your session expired. Sign in again.', 'انتهت جلستك. سجّل الدخول مرة أخرى.'))
			return
		}

		const userId = f.user.id
		const controller = new AbortController()
		controllerRef.current = controller
		const history: ChatTurn[] = [
			...turns,
			{ role: 'user' as const, content: question },
		].slice(-20).map((turn) => ({
			role: turn.role,
			content: turn.content.slice(0, 4000),
		}))
		const currencies = new Set(
			f.records.Account.filter((w) => !w.isArchived).map((w) => String(w.currency)),
		)
		const currency = wallet?.currency ||
			(currencies.size === 1 ? [...currencies][0] : undefined)
		let answer = ''
		const tools: string[] = []
		let hasTimedOut = false
		let timer: ReturnType<typeof setTimeout> | null = null
		const resetTimer = () => {
			if (timer) clearTimeout(timer)
			timer = setTimeout(() => {
				hasTimedOut = true
				controller.abort()
			}, 120000)
		}
		const isCurrent = () =>
			mounted.current && controllerRef.current === controller &&
			getSession()?.user.id === userId

		setError(null)
		setErrorStatus(null)
		setDraft('')
		setIsUsingTool(false)
		setExchange({ question, answer: '', tools: [], status: 'streaming' })
		resetTimer()

		try {
			await streamChat(
				{
					messages: history,
					...(walletId ? { accountId: walletId } : {}),
					...(currency ? { currency } : {}),
					locale,
				},
				userId,
				controller.signal,
				(event) => {
					if (!isCurrent() || controller.signal.aborted) return
					resetTimer()
					if (event.type === 'text') {
						answer += event.text
						setIsUsingTool(false)
						setExchange({
							question,
							answer,
							tools: [...tools],
							status: 'streaming',
						})
					} else if (event.type === 'tool') {
						tools.push(event.name)
						setIsUsingTool(true)
						setExchange({
							question,
							answer,
							tools: [...tools],
							status: 'streaming',
						})
					}
				},
			)
			if (!isCurrent()) return
			if (controller.signal.aborted) throw new Error('Aborted')
			if (!answer.trim()) {
				throw new Error(tr(
					'The assistant returned an empty response.',
					'أعاد المساعد ردًا فارغًا.',
				))
			}
			setTurns((current) => [
				...current,
				{ role: 'user', content: question },
				{ role: 'assistant', content: answer },
			])
			setExchange(null)
		} catch (err) {
			if (!mounted.current || controllerRef.current !== controller) return
			const isStopped = controller.signal.aborted && !hasTimedOut
			setDraft(question)
			setExchange({
				question,
				answer,
				tools: [...tools],
				status: isStopped ? 'stopped' : 'error',
			})
			if (!isStopped) {
				const status = err instanceof ApiError ? err.status : null
				setErrorStatus(status)
				if (hasTimedOut) {
					setError(tr(
						'The assistant took too long to respond. Try again.',
						'استغرق المساعد وقتًا طويلًا للرد. حاول مرة أخرى.',
					))
				} else if (status === 402) {
					setError(tr(
						'You have used this month’s assistant messages.',
						'استهلكت رسائل المساعد لهذا الشهر.',
					))
				} else if (status === 403) {
					setError(tr(
						'AI features are disabled or unavailable for your account.',
						'ميزات الذكاء الاصطناعي معطّلة أو غير متاحة لحسابك.',
					))
				} else if (status === 401) {
					setError(tr('Your session expired. Sign in again.', 'انتهت جلستك. سجّل الدخول مرة أخرى.'))
				} else if (status === 429) {
					setError(tr(
						'Too many requests. Wait a moment and try again.',
						'طلبات كثيرة جدًا. انتظر قليلًا ثم حاول مرة أخرى.',
					))
				} else if (status === 503) {
					setError(tr('The assistant is currently unavailable.', 'المساعد غير متاح حاليًا.'))
				} else if (err instanceof ApiError && err.code === 'INTERRUPTED') {
					setError(tr(
						'The connection ended before the response completed.',
						'انقطع الاتصال قبل اكتمال الرد.',
					))
				} else if (err instanceof TypeError) {
					setError(tr(
						'Could not reach the server. Check your connection and try again.',
						'تعذر الوصول إلى الخادم. تحقق من الاتصال وحاول مرة أخرى.',
					))
				} else {
					setError(errorMessage(err) || tr(
						'Something went wrong. Try again.',
						'حدث خطأ ما. حاول مرة أخرى.',
					))
				}
			}
		} finally {
			if (timer) clearTimeout(timer)
			if (controllerRef.current === controller) {
				controllerRef.current = null
				if (mounted.current) {
					setIsUsingTool(false)
					if (f.isOnline && getSession()?.user.id === userId) usage.reload()
				}
			}
		}
	}

	const stop = () => controllerRef.current?.abort()

	const clear = async () => {
		const ok = await confirmAction(
			tr('New conversation', 'محادثة جديدة'),
			tr('Clear the current conversation?', 'هل تريد مسح المحادثة الحالية؟'),
			tr('Clear', 'مسح'),
			tr('Cancel', 'إلغاء'),
		)
		if (!ok) return
		controllerRef.current?.abort()
		controllerRef.current = null
		setTurns([])
		setExchange(null)
		setDraft('')
		setError(null)
		setErrorStatus(null)
		setIsUsingTool(false)
	}

	const copy = async (content: string) => {
		try {
			await Clipboard.setStringAsync(content)
		} catch (err) {
			setError(errorMessage(err))
		}
	}

	const title = tr('Assistant', 'المساعد')
	const onBack = f.canGoBack ? f.goBack : undefined
	if (!f.store || !f.user) {
		return <Screen title={title} onBack={onBack}><Loading /></Screen>
	}

	const suggestions = [
		tr('How much did I spend last month?', 'كم أنفقت الشهر الماضي؟'),
		tr('What do I spend the most on?', 'ما أكثر ما أنفق عليه؟'),
		tr('Am I over any budget?', 'هل تجاوزت أي ميزانية؟'),
	]
	const chatUsage = usage.data?.features?.find((feature) => feature.feature === 'chat')
	const canSend = f.isOnline && !f.isSessionExpired && !isAiDisabled &&
		!isStreaming && !isWalletMissing

	return (
		<Screen title={title} onBack={onBack} isScrollable={false}>
			<ScrollView
				ref={scrollRef}
				style={{ flex: 1 }}
				contentContainerStyle={{ gap: 12, paddingBottom: 12 }}
				keyboardShouldPersistTaps="handled"
				onContentSizeChange={() => {
					if (isStreaming) scrollRef.current?.scrollToEnd({ animated: false })
				}}
			>
				<AppText isMuted>
					{tr('Ask about your spending', 'اسأل عن مصروفاتك')}
				</AppText>
				{!f.isOnline ? (
					<Card>
						<AppText>
							{tr(
								'You are offline. The assistant requires an internet connection. Your message will be kept for later.',
								'أنت غير متصل. يحتاج المساعد إلى اتصال بالإنترنت. سيتم الاحتفاظ برسالتك لاحقًا.',
							)}
						</AppText>
					</Card>
				) : null}

				{isAiDisabled ? (
					<StateMessage
						title={tr('AI features are disabled', 'ميزات الذكاء الاصطناعي معطّلة')}
						description={tr(
							'Enable AI features in your profile to use the assistant.',
							'فعّل ميزات الذكاء الاصطناعي من ملفك الشخصي لاستخدام المساعد.',
						)}
						actionLabel={tr('Open profile', 'فتح الملف الشخصي')}
						onAction={() => f.navigate('profile')}
					/>
				) : (
					<>
						{!isStreaming && turns.length === 0 && !exchange ? (
							<Select
								label={tr('Wallet', 'المحفظة')}
								value={walletId}
								required
								onChange={setWalletId}
								options={[
									{ value: '', label: tr('All wallets', 'جميع المحافظ') },
									...f.records.Account.map((w) => ({
										value: w.id,
										label: `${w.name} (${w.currency})`,
									})),
								]}
							/>
						) : (
							<Row>
								<AppText variant="caption" isMuted>
									{tr('Wallet', 'المحفظة')}: {wallet
										? `${wallet.name} (${wallet.currency})`
										: walletId
											? tr('Unavailable wallet', 'محفظة غير متاحة')
											: tr('All wallets', 'جميع المحافظ')}
								</AppText>
								<Button
									label={tr('New conversation', 'محادثة جديدة')}
									variant="ghost"
									onPress={() => void clear()}
								/>
							</Row>
						)}

						{chatUsage && !usage.data?.userPays && chatUsage.cap > 0 ? (
							<AppText variant="caption" isMuted>
								{tr('Messages used this month', 'الرسائل المستخدمة هذا الشهر')}: {chatUsage.calls} / {chatUsage.cap}
							</AppText>
						) : null}
						{usage.isLoading && !usage.data && f.isOnline ? (
							<ActivityIndicator
								accessibilityLabel={tr('Loading usage', 'جارٍ تحميل الاستخدام')}
								color={colors.primary}
							/>
						) : null}
						{usage.error && f.isOnline ? (
							<Row>
								<AppText variant="caption" isMuted>
									{tr('Could not load usage information.', 'تعذر تحميل معلومات الاستخدام.')}
								</AppText>
								<Button
									label={tr('Retry', 'إعادة المحاولة')}
									variant="ghost"
									onPress={usage.reload}
								/>
							</Row>
						) : null}

						{turns.length === 0 && !exchange ? (
							<Card>
								<AppText variant="heading">
									{tr('Ask me about your money', 'اسألني عن أموالك')}
								</AppText>
								<AppText isMuted>
									{tr(
										'I can read your transactions, budgets, debts and goals. I cannot change them.',
										'أستطيع قراءة معاملاتك وميزانياتك وديونك وأهدافك، ولا أستطيع تعديلها.',
									)}
								</AppText>
								{suggestions.map((suggestion) => (
									<Button
										key={suggestion}
										label={suggestion}
										variant="secondary"
										isDisabled={!canSend || isCapped}
										onPress={() => void send(suggestion)}
									/>
								))}
							</Card>
						) : null}

						{turns.map((turn, index) => (
							<Card
								key={index}
								style={turn.role === 'user'
									? { backgroundColor: colors.primarySoft }
									: undefined}
							>
								<AppText variant="caption" isMuted>
									{turn.role === 'user' ? tr('You', 'أنت') : tr('Assistant', 'المساعد')}
								</AppText>
								<AppText selectable>{turn.content}</AppText>
								{turn.role === 'assistant' ? (
									<Button
										label={tr('Copy', 'نسخ')}
										variant="ghost"
										onPress={() => void copy(turn.content)}
									/>
								) : null}
							</Card>
						))}

						{exchange ? (
							<>
								<Card style={{ backgroundColor: colors.primarySoft }}>
									<AppText variant="caption" isMuted>{tr('You', 'أنت')}</AppText>
									<AppText selectable>{exchange.question}</AppText>
								</Card>
								<Card>
									<AppText variant="caption" isMuted>{tr('Assistant', 'المساعد')}</AppText>
									{[...new Set(exchange.tools)].map((tool) => (
										<AppText key={tool} variant="caption" isMuted>
											{toolName(tool)}
										</AppText>
									))}
									{exchange.answer ? (
										<AppText selectable accessibilityLiveRegion="polite">
											{exchange.answer}
										</AppText>
									) : null}
									{isStreaming ? (
										<Row>
											<ActivityIndicator color={colors.primary} />
											<AppText isMuted>
												{isUsingTool
													? tr('Checking your data…', 'جارٍ مراجعة بياناتك…')
													: exchange.answer
														? tr('Writing response…', 'جارٍ كتابة الرد…')
														: tr('Thinking…', 'جارٍ التفكير…')}
											</AppText>
										</Row>
									) : (
										<>
											<AppText variant="caption" isMuted>
												{exchange.status === 'stopped'
													? tr('Response stopped.', 'تم إيقاف الرد.')
													: tr('Response incomplete.', 'الرد غير مكتمل.')}
											</AppText>
											<Button
												label={tr('Retry', 'إعادة المحاولة')}
												variant="secondary"
												isDisabled={!canSend || isCapped}
												onPress={() => void send(draft.trim() || exchange.question)}
											/>
										</>
									)}
								</Card>
							</>
						) : null}

						{error ? (
							<AppText accessibilityRole="alert" style={{ color: colors.danger }}>
								{error}
							</AppText>
						) : null}
						{errorStatus === 403 ? (
							<Button
								label={tr('Open profile', 'فتح الملف الشخصي')}
								variant="secondary"
								onPress={() => f.navigate('profile')}
							/>
						) : null}
						{isCapped ? (
							<Card>
								<AppText>
									{tr(
										'You have reached your monthly assistant limit.',
										'وصلت إلى الحد الشهري لاستخدام المساعد.',
									)}
								</AppText>
								<Row>
									<Button
										label={tr('View Pro', 'عرض Pro')}
										onPress={() => f.navigate('pro')}
									/>
									<Button
										label={tr('Open profile', 'فتح الملف الشخصي')}
										variant="secondary"
										onPress={() => f.navigate('profile')}
									/>
								</Row>
							</Card>
						) : null}
					</>
				)}
			</ScrollView>

			{!isAiDisabled ? (
				<View style={{ gap: 8 }}>
					<Field
						label={tr('Message', 'الرسالة')}
						value={draft}
						onChangeText={setDraft}
						placeholder={tr('Ask about your spending…', 'اسأل عن مصروفاتك…')}
						maxLength={4000}
						multiline
						editable={!isStreaming}
						style={{ maxHeight: 120 }}
						hint={`${draft.length} / 4000`}
					/>
					{isStreaming ? (
						<Button
							label={tr('Stop', 'إيقاف')}
							variant="danger"
							onPress={stop}
						/>
					) : (
						<Button
							label={tr('Send', 'إرسال')}
							onPress={() => void send(draft)}
							isDisabled={!canSend || !draft.trim() || isCapped}
						/>
					)}
					<AppText variant="caption" isMuted isCentered>
						{tr(
							'The assistant may make mistakes. Verify important information in your records.',
							'قد يخطئ المساعد. تحقّق من أي معلومة مهمة من سجلاتك.',
						)}
					</AppText>
				</View>
			) : null}
		</Screen>
	)
}

/** Provides an account-isolated, streaming financial assistant conversation. */
export function AssistantScreen () {
	const { user } = useApp()
	return <AssistantContent key={user?.id || 'signed-out'} />
}
