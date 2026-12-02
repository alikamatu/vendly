import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { VerndlyAiIcon, VerndlyAiOrb } from '@/components/ai-orb';
import { fadeInUp, IconCircleButton, SpringPressable } from '@/components/motion';
import { Skeleton } from '@/components/skeleton';
import { useThemeColors } from '@/components/ui';
import { aiApi, type AiBuyerSearchResponse, type AiConversationTurn } from '@/lib/api';
import { formatPrice } from '@/lib/format';
import { hapticSelect, hapticTap } from '@/lib/haptics';

const STARTER_PROMPTS = [
  'Hey! What can you help me find?',
  'Laptops for work or school',
  'Gift ideas under GH₵ 200',
  'Affordable sneakers in stock',
  'How does 3-day escrow work?',
];

interface AssistantTurn {
  id: string;
  prompt: string;
  status: 'loading' | 'done' | 'error';
  result?: AiBuyerSearchResponse;
  error?: string;
}

function buildFilterPills(res: AiBuyerSearchResponse): string[] {
  if (res.intent === 'chat') return [];
  const pills: string[] = [];
  const f = res.filters;
  if (f.category) pills.push(f.category);
  if (f.subcategory && f.subcategory.toLowerCase() !== (f.category || '').toLowerCase()) {
    pills.push(f.subcategory);
  }
  if (f.brand) pills.push(f.brand);
  if (f.min_price !== null && f.max_price !== null) {
    pills.push(`GH₵ ${f.min_price}–${f.max_price}`);
  } else if (f.max_price !== null) {
    pills.push(`Under GH₵ ${f.max_price}`);
  } else if (f.min_price !== null) {
    pills.push(`From GH₵ ${f.min_price}`);
  }
  if (f.condition) {
    pills.push(
      f.condition === 'new' ? 'Brand New' : f.condition === 'used' ? 'Pre-owned' : 'Refurbished',
    );
  }
  if (f.sort === 'price_asc') pills.push('Lowest price');
  if (f.sort === 'discount_desc') pills.push('Best deals');
  return pills;
}

export function VerndlyAiSheet({
  visible,
  initialPrompt,
  onClose,
}: {
  visible: boolean;
  initialPrompt?: string | null;
  onClose: () => void;
}) {
  const colors = useThemeColors();
  const router = useRouter();
  const [input, setInput] = useState('');
  const [turns, setTurns] = useState<AssistantTurn[]>([]);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const turnsRef = useRef<AssistantTurn[]>([]);
  const lastSubmittedInitial = useRef<string | null>(null);

  useEffect(() => {
    turnsRef.current = turns;
  }, [turns]);

  const isLoading = turns.some((t) => t.status === 'loading');

  const submitPrompt = useCallback(async (raw: string) => {
    const clean = raw.trim();
    if (clean.length < 2) return;

    hapticTap();
    const history: AiConversationTurn[] = turnsRef.current
      .filter((t) => t.status === 'done' && t.result)
      .slice(-4)
      .flatMap((t) => [
        { role: 'user' as const, text: t.prompt },
        { role: 'assistant' as const, text: t.result!.summary },
      ]);

    const turnId = `ai_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setInput('');
    setTurns((prev) => [...prev, { id: turnId, prompt: clean, status: 'loading' }]);

    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);

    try {
      const res = await aiApi.buyerSearch(clean, 8, history);
      setTurns((prev) =>
        prev.map((t) => (t.id === turnId ? { ...t, status: 'done', result: res } : t)),
      );
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 120);
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : 'Verndly AI could not reply right now. Please try again.';
      setTurns((prev) =>
        prev.map((t) => (t.id === turnId ? { ...t, status: 'error', error: message } : t)),
      );
    }
  }, []);

  useEffect(() => {
    if (visible && initialPrompt && initialPrompt !== lastSubmittedInitial.current) {
      lastSubmittedInitial.current = initialPrompt;
      void submitPrompt(initialPrompt);
    }
    if (!visible) {
      lastSubmittedInitial.current = null;
    }
  }, [visible, initialPrompt, submitPrompt]);

  function openProduct(productId: string) {
    hapticSelect();
    onClose();
    router.push({ pathname: '/product/[id]', params: { id: productId } });
  }

  function browseFilters(res: AiBuyerSearchResponse) {
    hapticSelect();
    onClose();
    router.push({
      pathname: '/explore',
      params: {
        category: res.filters.category ?? undefined,
        subcategory: res.filters.subcategory ?? undefined,
        brand: res.filters.brand ?? undefined,
        sort: res.filters.sort ?? undefined,
        q: res.filters.keywords?.length ? res.filters.keywords.join(' ') : undefined,
      },
    });
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView
        edges={['top', 'bottom']}
        style={{ flex: 1, backgroundColor: colors.background }}
      >
        {/* Minimal clean header */}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: 16,
            paddingVertical: 12,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: colors.border,
          }}
        >
          <View className="flex-row items-center gap-2.5">
            <VerndlyAiOrb size="sm" active={isLoading} />
            <View>
              <Text className="text-sm font-semibold tracking-tight text-neutral-950 dark:text-neutral-50">
                Verndly AI
              </Text>
              <Text className="text-muted dark:text-muted-dark text-[11px]">
                Shop verified stores in plain English
              </Text>
            </View>
          </View>
          <View className="flex-row items-center gap-2">
            {turns.length > 0 ? (
              <IconCircleButton
                icon="refresh-outline"
                size={34}
                iconSize={16}
                accessibilityLabel="Reset chat"
                onPress={() => setTurns([])}
              />
            ) : null}
            <IconCircleButton
              icon="close"
              size={34}
              iconSize={18}
              accessibilityLabel="Close Verndly AI"
              onPress={onClose}
            />
          </View>
        </View>

        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={{ flex: 1 }}
        >
          <ScrollView
            ref={scrollRef}
            className="flex-1"
            contentContainerStyle={{ padding: 16, gap: 18, paddingBottom: 24 }}
            keyboardShouldPersistTaps="handled"
          >
            {turns.length === 0 ? (
              <Animated.View entering={fadeInUp(40, 14)} className="items-center gap-4 pt-8">
                <VerndlyAiOrb size="hero" isTypingPrompt={input.trim().length > 0} />
                <View className="items-center gap-1.5 px-4">
                  <Text className="text-center text-2xl font-semibold tracking-tight text-neutral-950 dark:text-neutral-50">
                    Ask Verndly anything.
                  </Text>
                  <Text className="text-muted dark:text-muted-dark text-center text-xs leading-5">
                    Describe what you want by budget, size, brand, or category — Verndly searches
                    verified Ghanaian stores live.
                  </Text>
                </View>

                <View className="mt-2 w-full flex-row flex-wrap justify-center gap-2">
                  {STARTER_PROMPTS.map((prompt) => (
                    <SpringPressable
                      key={prompt}
                      haptic="select"
                      onPress={() => void submitPrompt(prompt)}
                      style={{ backgroundColor: colors.surface }}
                      className="rounded-full px-4 py-2"
                    >
                      <Text className="text-xs font-medium text-neutral-800 dark:text-neutral-200">
                        {prompt}
                      </Text>
                    </SpringPressable>
                  ))}
                </View>
              </Animated.View>
            ) : (
              turns.map((turn) => {
                const pills = turn.result ? buildFilterPills(turn.result) : [];
                return (
                  <Animated.View key={turn.id} entering={fadeInUp(0, 10)} className="gap-3">
                    {/* User bubble */}
                    <View className="self-end rounded-3xl rounded-br-md bg-neutral-950 px-4 py-2.5 dark:bg-white">
                      <Text className="text-sm text-white dark:text-neutral-950">
                        {turn.prompt}
                      </Text>
                    </View>

                    {/* Assistant bubble */}
                    {turn.status === 'loading' ? (
                      <View
                        style={{ backgroundColor: colors.surface }}
                        className="gap-2.5 rounded-3xl p-4"
                      >
                        <View className="flex-row items-center gap-2">
                          <VerndlyAiIcon size={20} mood="working" />
                          <Text className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                            Searching verified stores…
                          </Text>
                        </View>
                        <Skeleton width="88%" height={10} radius={5} />
                        <Skeleton width="62%" height={10} radius={5} />
                      </View>
                    ) : turn.status === 'error' ? (
                      <View style={{ backgroundColor: colors.surface }} className="rounded-2xl p-4">
                        <Text className="text-muted text-xs">{turn.error}</Text>
                      </View>
                    ) : turn.result ? (
                      <View className="gap-3">
                        <View
                          style={{ backgroundColor: colors.surface }}
                          className="gap-2.5 rounded-3xl p-4"
                        >
                          <View className="flex-row items-center gap-1.5">
                            <VerndlyAiIcon size={16} animated={false} />
                            <Text className="text-muted text-[11px] font-medium">Verndly AI</Text>
                          </View>
                          <Text className="text-sm leading-5 text-neutral-900 dark:text-neutral-100">
                            {turn.result.summary}
                          </Text>

                          {pills.length > 0 ? (
                            <View className="flex-row flex-wrap gap-1.5 pt-0.5">
                              {pills.map((pill) => (
                                <View
                                  key={pill}
                                  style={{ backgroundColor: colors.background }}
                                  className="rounded-full px-2.5 py-1"
                                >
                                  <Text className="text-[11px] font-medium text-neutral-700 dark:text-neutral-300">
                                    {pill}
                                  </Text>
                                </View>
                              ))}
                            </View>
                          ) : null}
                        </View>

                        {/* Cover product match cards */}
                        {turn.result.products.length > 0 ? (
                          <ScrollView
                            horizontal
                            showsHorizontalScrollIndicator={false}
                            contentContainerStyle={{ gap: 10, paddingRight: 8 }}
                          >
                            {turn.result.products.map((p) => (
                              <SpringPressable
                                key={p.id}
                                haptic="select"
                                onPress={() => openProduct(p.id)}
                                style={{ width: 152 }}
                              >
                                <View
                                  style={{
                                    height: 164,
                                    borderRadius: 20,
                                    overflow: 'hidden',
                                    backgroundColor: colors.surface,
                                  }}
                                >
                                  {p.image_urls?.[0] ? (
                                    <Image
                                      source={{ uri: p.image_urls[0] }}
                                      style={{ width: '100%', height: '100%' }}
                                      contentFit="cover"
                                      transition={200}
                                    />
                                  ) : (
                                    <View className="flex-1 items-center justify-center">
                                      <Ionicons
                                        name="image-outline"
                                        size={22}
                                        color={colors.muted}
                                      />
                                    </View>
                                  )}
                                </View>
                                <View className="gap-0.5 px-1 pt-2">
                                  <Text
                                    numberOfLines={1}
                                    className="text-xs text-neutral-900 dark:text-neutral-100"
                                  >
                                    {p.title}
                                  </Text>
                                  <Text className="text-accent text-xs font-medium">
                                    {formatPrice(p.price, p.currency)}
                                  </Text>
                                  <Text
                                    numberOfLines={1}
                                    className="text-muted dark:text-muted-dark text-[10px]"
                                  >
                                    @{p.seller.store_link}
                                  </Text>
                                </View>
                              </SpringPressable>
                            ))}
                          </ScrollView>
                        ) : null}

                        <View className="flex-row flex-wrap items-center gap-2">
                          {turn.result.total > 0 ? (
                            <SpringPressable
                              haptic="tap"
                              onPress={() => browseFilters(turn.result!)}
                              className="flex-row items-center gap-1 rounded-full bg-neutral-950 px-3.5 py-2 dark:bg-white"
                            >
                              <Text className="text-xs font-semibold text-white dark:text-neutral-950">
                                See all {turn.result.total}
                              </Text>
                              <Ionicons
                                name="arrow-forward"
                                size={12}
                                color={colors.dark ? '#0a0a0a' : '#ffffff'}
                              />
                            </SpringPressable>
                          ) : null}

                          {(turn.result.follow_ups ?? []).slice(0, 3).map((fu) => (
                            <SpringPressable
                              key={fu}
                              haptic="select"
                              onPress={() => void submitPrompt(fu)}
                              style={{ backgroundColor: colors.surface }}
                              className="rounded-full px-3.5 py-1.5"
                            >
                              <Text className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                                {fu}
                              </Text>
                            </SpringPressable>
                          ))}
                        </View>
                      </View>
                    ) : null}
                  </Animated.View>
                );
              })
            )}
          </ScrollView>

          {/* Minimal flat bg-surface composer */}
          <View className="px-4 pb-3 pt-2">
            <View
              style={{ backgroundColor: colors.surface }}
              className="flex-row items-center gap-2.5 rounded-full py-1.5 pl-3.5 pr-1.5"
            >
              <VerndlyAiIcon
                size={20}
                mood={isLoading ? 'working' : 'idle'}
                isTypingPrompt={input.trim().length > 0}
              />
              <TextInput
                value={input}
                onChangeText={setInput}
                placeholder="Ask Verndly AI…"
                placeholderTextColor={colors.muted}
                returnKeyType="send"
                onSubmitEditing={() => {
                  if (!isLoading) void submitPrompt(input);
                }}
                className="flex-1 py-2 text-sm text-neutral-950 dark:text-neutral-50"
              />
              <Pressable
                disabled={isLoading || input.trim().length < 2}
                onPress={() => void submitPrompt(input)}
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 18,
                  backgroundColor:
                    input.trim().length >= 2 && !isLoading ? colors.foreground : 'transparent',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Ionicons
                  name="arrow-up"
                  size={17}
                  color={input.trim().length >= 2 && !isLoading ? colors.background : colors.muted}
                />
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
