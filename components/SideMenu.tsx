import { ModalCloseButton } from "./ModalCloseButton";
import { BackButton } from "./SurfacePage";
import { HistoryModal } from "./HistoryModal";
import { useSync, visible } from '@/src/providers/SyncProvider';
import { SymbolView } from 'expo-symbols';
import { NavigationIcon } from "./HeaderIcons";
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import { ThemeChoices } from './ThemeChoices';
import { PanelNavigationGuard } from './PanelNavigationGuard';
import { createContext, useCallback, useContext, useEffect, useReducer, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Platform, Pressable, ScrollView, Text as NativeText, View, KeyboardAvoidingView, useWindowDimensions } from 'react-native';
import { Text } from '@/components/Themed';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PrimaryPanels, panelTitles, type PrimaryPanel } from './PrimaryPanels';
import { useAppTheme } from './ThemeProvider';
import { useAuth } from '@/src/providers/AuthProvider';
import { isSupportAdmin } from '@/constants/SupportAdmin';
import { router, usePathname } from 'expo-router';
import { initialMenuState, menuReducer } from '@/utils/menuNavigation';

const MenuContext = createContext<{ openMenu: () => void; openPanel: (panel: PrimaryPanel) => void; setExternalOverlay: (active: boolean) => void }>({ openMenu: () => {}, openPanel: () => {}, setExternalOverlay: () => {} });
export const useCalendarOverlay = () => useContext(MenuContext).setExternalOverlay;
export const usePrimaryPanel = () => useContext(MenuContext).openPanel;
export function MenuButton() {
  const { openMenu: open } = useContext(MenuContext);
  const { theme } = useAppTheme();
  return <Pressable accessibilityRole="button" accessibilityLabel="Open navigation menu" onPress={open} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><View style={{ gap: 5, alignItems: 'center' }}>{[25, 19, 25].map((width, i) => <View key={i} style={{ width, height: 2.5, borderRadius: 3, backgroundColor: theme.colors.onBackground }} />)}</View></Pressable>;
}
export function SideMenuProvider({ children }: { children: ReactNode }) {
  const guard = useRef<(() => void) | undefined>(undefined);
  const registerGuard = useCallback((onBlocked: () => void) => {
    guard.current = onBlocked;
    return () => { if (guard.current === onBlocked) guard.current = undefined; };
  }, []);
  const navigate = (action: () => void) => {
    if (guard.current) guard.current();
    else action();
  };
  const [themesOpen, setThemesOpen] = useState(false);
  const [externalOverlay, setExternalOverlay] = useState(false);
  const [menu, dispatch] = useReducer(menuReducer, initialMenuState);
  const { open, pages } = menu;
  const pathname = usePathname();
  const [mounted, setMounted] = useState(false);
  const [slide] = useState(() => new Animated.Value(0));
  const [shownPages, setShownPages] = useState(pages);
  if (open && !mounted) setMounted(true);
  if (open && shownPages !== pages) setShownPages(pages);
  const activePages = open ? pages : shownPages;
  const panel = activePages.at(-1);
  const heading = useRef<ComponentRef<typeof NativeText>>(null);
  const focusHeading = useCallback(() => {
    const target = heading.current;
    if (!target) return;
    if (Platform.OS === 'web') {
      const element = target as unknown as HTMLElement;
      element.tabIndex = -1;
      element.focus();
    } else AccessibilityInfo.sendAccessibilityEvent(target, 'focus');
  }, []);
  useEffect(() => {
    if (!open || !panel) return;
    const frame = requestAnimationFrame(focusHeading);
    return () => cancelAnimationFrame(frame);
  }, [focusHeading, open, panel]);
  useEffect(() => {
    const animation = Animated.timing(slide, {
      toValue: open ? 1 : 0,
      duration: 220,
      useNativeDriver: Platform.OS !== 'web',
    });
    animation.start(({ finished }) => { if (finished && !open) setMounted(false); });
    return () => animation.stop();
  }, [open, slide]);
  const { width } = useWindowDimensions();
  const narrow = width < 520;
  const compact = width < 680 && !!panel && !narrow;
  const railWidth = narrow ? width : compact ? 240 : Math.min(280, width * 0.82);
  const finishSwipe = useCallback(({ translationX, velocityX }: { translationX: number; velocityX: number }, success: boolean) => {
      if (success && (translationX < -70 || translationX < -25 && velocityX < -650) && !guard.current) {
        setThemesOpen(false); dispatch({ type: 'close' });
      } else {
        if (success && guard.current && translationX < -70) guard.current();
        Animated.spring(slide, { toValue: 1, damping: 23, stiffness: 220, overshootClamping: true,
          useNativeDriver: Platform.OS !== 'web' }).start();
      }
    }, [guard, slide, dispatch]);
  const [panelSlide] = useState(() => new Animated.Value(0));
  const panelSwipe = Gesture.Pan().enabled(open && !!panel).activeOffsetX(-14).failOffsetY([-22, 22]).runOnJS(true)
    .onStart(() => panelSlide.stopAnimation())
    .onUpdate(({ translationX }) => panelSlide.setValue(Math.min(0, translationX)))
    // Gesture Handler invokes this only after the gesture ends.
    // eslint-disable-next-line react-hooks/refs
    .onFinalize(({ translationX, velocityX }, success) => {
      const dismiss = success && (translationX < -70 || translationX < -25 && velocityX < -650);
      // Respect unsaved changes exactly as the close/back buttons do.
      if (dismiss && !guard.current) {
        Animated.timing(panelSlide, { toValue: -width, duration: 180, useNativeDriver: Platform.OS !== 'web' })
          .start(({ finished }) => {
            if (finished) dispatch({ type: 'close-panel' });
            panelSlide.setValue(0);
          });
      } else {
        if (dismiss) guard.current?.();
        Animated.spring(panelSlide, { toValue: 0, useNativeDriver: Platform.OS !== 'web' }).start();
      }
    });
  const dismissSwipe = Gesture.Pan().enabled(open && !panel).activeOffsetX(-14).failOffsetY([-22, 22]).runOnJS(true)
    .onStart(() => { slide.stopAnimation(); })
    .onUpdate(({ translationX }) => { slide.setValue(Math.max(0, Math.min(1, 1 + translationX / width))); })
    // Gesture Handler stores this callback and invokes it only after the gesture ends.
    // eslint-disable-next-line react-hooks/refs
    .onEnd(finishSwipe);
  const { theme, styles: g } = useAppTheme();
  const { signOut, profile } = useAuth();
  const { store } = useSync();
  const avatarId = store ? visible(store, 'avatar')?.id : 'flower';
  const avatar = ({ flower: '✿', dove: '🕊', heart: '♡', cross: '✝', sun: '☼', leaf: '❧' } as Record<string,string>)[String(avatarId)] ?? '✿';
  const openPanel = useCallback((value: PrimaryPanel) => {
    if (guard.current) { guard.current(); return; }
    if (value === 'themes') { dispatch({ type: 'close-panel' }); setThemesOpen(previous => !previous); }
    else { setThemesOpen(false); dispatch({ type: 'select', panel: value }); }
  }, []);
  const items: { label: string; icon: string; id: PrimaryPanel; group?: string }[] = [{ label: 'My Account', icon: avatar, id: 'account', group: 'Account' }, { label: 'Themes', icon: 'palette', id: 'themes' }, { label: 'Cycle Settings', icon: '◷', id: 'settings', group: 'Tracking' }, { label: 'Insights', icon: '◷', id: 'insights' }, { label: 'Subscription / Billing', icon: '', id: 'subscription', group: 'More' }, { label: 'Help & Support', icon: '?', id: 'support' }];
  const divider = <View style={{ height: 1, backgroundColor: theme.colors.border, marginHorizontal: compact ? 6 : 12 }} />;
  const inactive = open || mounted || externalOverlay;
  const softenCalendar = (open && !!panel) || externalOverlay;
  const nativeBlur = Platform.OS === 'android' && Number(Platform.Version) >= 31;
  return <PanelNavigationGuard.Provider value={registerGuard}><MenuContext.Provider value={{ openMenu: () => dispatch({ type: 'open' }), openPanel, setExternalOverlay }}>
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1, filter: softenCalendar ? (Platform.OS === 'web' ? 'blur(6px)' : nativeBlur ? [{ blur: 6 }] : undefined) : undefined, opacity: softenCalendar && Platform.OS !== 'web' && !nativeBlur ? 0.45 : 1 }} accessibilityElementsHidden={inactive} importantForAccessibility={inactive ? 'no-hide-descendants' : 'auto'}>{children}</View>
    </View>
    <HistoryModal retainHistoryWhenHidden historyDepth={open ? 1 + pages.length + Number(themesOpen) : 0} visible={(open || mounted) && pathname !== '/delete-account' && pathname !== '/delete-data' && pathname !== '/support-admin'} transparent animationType="none" onShow={focusHeading}
      onRequestClose={() => navigate(() => { if (themesOpen) setThemesOpen(false); else dispatch({ type: 'back' }); })}>
      <GestureHandlerRootView style={{ flex: 1 }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Animated.View style={{ pointerEvents: "none", position: 'absolute', inset: 0, opacity: slide, backgroundColor: themesOpen ? 'transparent' : theme.colors.overlay }} />
        <Animated.View style={{ pointerEvents: open ? 'auto' : 'none', flex: 1, transform: [{ translateX: slide.interpolate({ inputRange: [0, 1], outputRange: [-width, 0] }) }] }}>
        <GestureDetector gesture={dismissSwipe}><SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, flexDirection: 'row', pointerEvents: 'box-none' }}>
          <View style={{ width: railWidth, display: narrow && panel ? 'none' : 'flex', backgroundColor: theme.colors.surface, borderRightWidth: 1, borderColor: theme.colors.border, borderTopRightRadius: theme.radius.card, borderBottomRightRadius: theme.radius.card, overflow: "hidden" }}>
            <ScrollView contentContainerStyle={{ padding: compact ? 8 : 20, gap: 10 }} keyboardShouldPersistTaps="handled">
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                {!compact && <Text style={[g.heading, { flex: 1, fontSize: 25 }]}>✝ Crimson Rhythm</Text>}
                <ModalCloseButton label="Close menu and content" onPress={() => navigate(() => { setThemesOpen(false); dispatch({ type: 'close' }); })} />
              </View>
              {!compact && <Text style={[g.body, { fontStyle: 'italic' }]}>Grace for every cycle</Text>}
              {items.map(item => <View key={item.id}>
              {item.group && !compact && <Text style={{ color: theme.colors.muted, fontSize: 11, letterSpacing: 1.2, textTransform: 'uppercase', marginTop: item.id === 'account' ? 4 : 14, marginBottom: 2, paddingHorizontal: 12 }}>{item.group}</Text>}
              <Pressable accessibilityRole="button" accessibilityLabel={item.label} accessibilityState={{ selected: item.id === 'themes' ? themesOpen : activePages[0] === item.id, expanded: item.id === 'themes' ? themesOpen : undefined }} onPress={() => openPanel(item.id)} style={{ paddingVertical: 13, paddingHorizontal: compact ? 6 : 12, minHeight: 48, borderRadius: theme.radius.sm, backgroundColor: (item.id === 'themes' ? themesOpen : activePages[0] === item.id) ? theme.colors.roseWash : theme.colors.surface, gap: 6, flexDirection: compact ? 'column' : 'row', alignItems: compact ? 'center' : 'flex-start' }}>
                {item.id === 'subscription' ? <NavigationIcon name="moneybag" color={theme.colors.rose} /> : item.id === 'settings' || item.id === 'insights' ? <SymbolView
                  name={item.id === 'settings' ? { ios: 'calendar', android: 'calendar_today', web: 'calendar_today' }
                    : { ios: 'chart.bar', android: 'bar_chart', web: 'bar_chart' }}
                  tintColor={theme.colors.rose} size={24} /> : item.id === 'themes' ? <SymbolView name={{ ios: 'paintpalette.fill', android: 'palette', web: 'palette' }} tintColor={theme.colors.rose} size={22} /> : <Text style={{ color: theme.colors.rose, fontSize: 21 }}>{item.icon}</Text>}
                <Text style={{ color: theme.colors.text, fontSize: compact ? 12 : 16, flexShrink: 1, flexGrow: compact ? 0 : 1, flexBasis: compact ? "auto" : 0, textAlign: compact ? 'center' : 'left' }}>{item.label}</Text>
                {item.id === 'themes' && <Text accessible={false} style={{ color: theme.colors.rose, fontSize: 17 }}>{themesOpen ? '⌃' : '⌄'}</Text>}
              </Pressable>
              {item.id === 'themes' && themesOpen && <ThemeChoices />}
              {(item.id === 'themes' || item.id === 'insights') && <View style={{ marginTop: 10 }}>{divider}</View>}
              </View>)}
              {isSupportAdmin(profile) && (
                <Pressable accessibilityRole="button" accessibilityLabel="Admin page"
                  onPress={() => navigate(() => router.push('/support-admin'))}
                  style={{ padding: 12, minHeight: 48 }}>
                  <Text style={g.label}>Admin page</Text>
                </Pressable>
              )}
              {divider}
              <Pressable accessibilityRole="button" accessibilityLabel="Sign out" onPress={() => navigate(() => { dispatch({ type: 'close' }); void signOut().then(() => router.replace('/welcome')); })} style={{ paddingVertical: 10, paddingHorizontal: compact ? 6 : 12, minHeight: 44, flexDirection: compact ? 'column' : 'row', alignItems: compact ? 'center' : 'flex-start', gap: 6 }}><NavigationIcon name="signout" color={theme.colors.rose} /><Text style={{ color: theme.colors.rose, fontSize: compact ? 12 : 16 }}>Sign out</Text></Pressable>
            </ScrollView>
          </View>
          {!panel && <Pressable accessibilityRole="button" accessibilityLabel="Dismiss menu" onPress={() => navigate(() => { setThemesOpen(false); dispatch({ type: 'close' }); })} style={{ flex: 1 }} />}
          {panel && <GestureDetector gesture={panelSwipe}><Animated.View style={{ flex: 1, minWidth: 0, backgroundColor: theme.colors.surface, transform: [{ translateX: panelSlide }] }} onAccessibilityEscape={() => navigate(() => dispatch({ type: 'back' }))}>
            <View style={{ padding: compact ? 10 : 20, borderBottomWidth: 1, borderColor: theme.colors.border, gap: 6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <BackButton onPress={() => navigate(() => dispatch({ type: 'back' }))} />
                <ModalCloseButton label="Close panel" onPress={() => navigate(() => dispatch({ type: 'close' }))} />
              </View>
              <NativeText ref={heading} accessibilityRole="header"
                style={[g.heading, { fontSize: compact ? 24 : 30 }]}>{panelTitles[panel]}</NativeText>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[g.panelContent, { padding: compact ? 12 : 24 }]}>
              <PrimaryPanels key={activePages[0]} panel={panel} onClose={() => dispatch({ type: 'close-panel' })} onChange={value => navigate(() => {
                if (value === 'delete-account') router.push('/delete-account');
                else dispatch({ type: 'navigate', panel: value });
              })} />
            </ScrollView>
          </Animated.View></GestureDetector>}
        </SafeAreaView></GestureDetector>
        </Animated.View>
      </KeyboardAvoidingView>
      </GestureHandlerRootView>
    </HistoryModal>
  </MenuContext.Provider></PanelNavigationGuard.Provider>;
}
