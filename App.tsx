// Pacific Elite Rides — the client app (Andrii, 2026-11-11).
// It opens without an account: a guest can look around, fill in a booking and see the price; the email code is
// asked only when the request is sent (or from the Account tab).
// Sign in with an email code, book a ride with the price up front, follow it (status, chauffeur, car, flight),
// pay the Square invoice, get a push when it is confirmed or the chauffeur is on the way. Same database as
// PER CRM and PER Driver, reached only through the client_* functions (supabase/client_app.sql in the CRM repo).
import { useCallback, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { ActivityIndicator, Animated, AppState, Modal, Platform, ScrollView, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import { CormorantGaramond_600SemiBold, useFonts } from '@expo-google-fonts/cormorant-garamond';
import { StatusBar } from 'expo-status-bar';
import * as Notifications from 'expo-notifications';
import * as Linking from 'expo-linking';
import Constants from 'expo-constants';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './src/lib/supabase';
import { me as loadMe, registerPush, rides as loadRides, isUpcoming, type Me, type Ride } from './src/lib/api';
import Login from './src/screens/login';
import HomeScreen from './src/screens/home';
import RidesScreen from './src/screens/rides';
import RideScreen from './src/screens/ride';
import BookScreen, { type Prefill } from './src/screens/book';
import { card2027 } from './src/lib/estimate';
import AccountScreen, { GuestAccount } from './src/screens/account';
import Icon, { type IconName } from './src/components/icon';
import { Bone, GoldButton, haptic, Medal, NATIVE, reduceMotion, RideBones, T, Tap } from './src/components/ui';
import { forgetSaved, readSaved, writeSaved } from './src/lib/saved';
import { endLiveActivity, rideIdFromLink, syncLiveActivity } from './src/lib/live';
import { C } from './src/theme';
import { Column, Dialog, useDesktop } from './src/lib/layout';
import { Backdrop, DesktopAccount, DesktopHome, DesktopRides, TopNav } from './src/screens/desktop';

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

type Tab = 'home' | 'rides' | 'account';
const TABS: { key: Tab; label: string; icon: IconName }[] = [
  { key: 'home', label: 'Book', icon: 'car' },
  { key: 'rides', label: 'My rides', icon: 'calendar' },
  { key: 'account', label: 'Account', icon: 'user' },
];

/** A tab's screen fades in when it is chosen. */
function Fade({ children }: { children: ReactNode }) {
  const v = useRef(new Animated.Value(reduceMotion() ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(v, { toValue: 1, duration: 220, useNativeDriver: NATIVE }).start();
  }, [v]);
  return <Animated.View style={{ flex: 1, opacity: v }}>{children}</Animated.View>;
}

/** The icon of a tab gives a small jump when the tab is chosen. */
function Bounce({ on, children }: { on: boolean; children: ReactNode }) {
  const s = useRef(new Animated.Value(1)).current;
  const was = useRef(on);
  useEffect(() => {
    const chosen = on && !was.current;
    was.current = on;
    if (!chosen || reduceMotion()) return;
    Animated.sequence([
      Animated.timing(s, { toValue: 1.22, duration: 110, useNativeDriver: NATIVE }),
      Animated.spring(s, { toValue: 1, speed: 14, bounciness: 14, useNativeDriver: NATIVE }),
    ]).start();
  }, [on, s]);
  return <Animated.View style={{ transform: [{ scale: s }] }}>{children}</Animated.View>;
}

/** Nobody is signed in: the app still works, with empty lists and a sign-in step when a request is sent. */
const GUEST: Me = { id: 0, email: '', name: null, phone: null, places: [], ref_code: null, referrals: 0, referral_offer: null, demo: false };

function Main({ session }: { session: Session | null }) {
  const insets = useSafeAreaInsets();
  const userId = session?.user.id || null;
  const signedIn = useRef(!!userId);
  signedIn.current = !!userId;
  const [signIn, setSignIn] = useState(false);
  const [me, setMe] = useState<Me | null | undefined>(userId ? undefined : GUEST); // undefined = loading
  const [rides, setRides] = useState<Ride[]>([]);
  // The rides have arrived at least once (from the server, or the copy saved on the phone): until then the list
  // shows outlines instead of "No rides yet"
  const [loaded, setLoaded] = useState(false);
  const fresh = useRef(false); // the server has answered: a saved copy must not replace it
  const meNow = useRef<Me | null | undefined>(undefined);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<Tab>('home');
  // The three screens stand side by side: swipe left or right to move between them (2026-12-20)
  const pager = useRef<ComponentRef<typeof ScrollView>>(null);
  const [pageW, setPageW] = useState(0);
  const [pageH, setPageH] = useState(0);
  const page = { width: pageW, height: pageH }; // each screen gets the whole window of the row, so it scrolls by itself
  const heading = useRef<number | null>(null); // a tap on the tab bar is scrolling there: pages passed on the way do not count
  const pageX = useRef(0);
  const [open, setOpen] = useState<Ride | null>(null);
  const [booking, setBooking] = useState<Prefill | null>(null);
  const pushDone = useRef(false);
  const lastUser = useRef<string | null>(null);
  // The website layout (a computer's browser): the booking form lives on the first page instead of a sheet,
  // and a ride opens beside the list on My rides. `form.key` restarts the form with a new prefill.
  const desktop = useDesktop();
  const [form, setForm] = useState<{ key: number; prefill: Prefill }>({ key: 0, prefill: {} });
  const pageY = useRef(new Animated.Value(0)).current;
  const startBooking = (p?: Prefill) => {
    if (!desktop) return setBooking(p || {});
    if (p && Object.keys(p).length) setForm((f) => ({ key: f.key + 1, prefill: p }));
    setTab('home');
  };
  const showRide = (r: Ride) => {
    if (desktop) setTab('rides');
    setOpen(r);
  };

  const refresh = useCallback(async () => {
    if (!signedIn.current) return [] as Ride[];
    setRefreshing(true);
    try {
      const list = await loadRides();
      fresh.current = true;
      setRides(list);
      setLoaded(true);
      syncLiveActivity(list); // the ride on the lock screen follows what the server says
      setOpen((cur) => (cur ? list.find((r) => r.id === cur.id) || cur : cur));
      const { data } = await supabase.auth.getSession();
      if (data.session && meNow.current) writeSaved(data.session.user.id, meNow.current, list);
      return list;
    } catch (e) {
      console.log('RIDES ERROR', e instanceof Error ? e.message : String(e));
      return [] as Ride[];
    } finally {
      setRefreshing(false);
    }
  }, []);

  const reloadMe = useCallback(async () => {
    if (!signedIn.current) return;
    try {
      const m = await loadMe();
      meNow.current = m;
      setMe(m);
    } catch (e) {
      console.log('ME ERROR', e instanceof Error ? e.message : String(e));
      // no connection: the copy saved on the phone stays on the screen
      setMe((cur) => (cur && cur.id ? cur : null));
    }
  }, []);

  useEffect(() => {
    if (!userId) {
      // signed out (or never signed in): back to the guest view, and nothing of the account stays on the phone
      if (lastUser.current) {
        forgetSaved(lastUser.current);
        endLiveActivity(); // nothing of the account stays on the lock screen either
      }
      lastUser.current = null;
      meNow.current = undefined;
      fresh.current = false;
      setMe(GUEST);
      setRides([]);
      setLoaded(false);
      setOpen(null);
      pushDone.current = false;
      return;
    }
    lastUser.current = userId;
    fresh.current = false;
    let live = true;
    // what this phone saw last time goes on the screen at once; the server's answer replaces it a moment later
    readSaved(userId).then((s) => {
      if (!live || !s || fresh.current) return;
      if (meNow.current === undefined) {
        meNow.current = s.me;
        setMe((cur) => (cur === undefined ? s.me : cur));
      }
      setRides(s.rides);
      setLoaded(true);
    });
    reloadMe().then(() => refresh());
    return () => {
      live = false;
    };
  }, [userId, reloadMe, refresh]);

  // The tab bar and the swipe move the same row of screens
  useEffect(() => {
    if (!pageW) return;
    const i = TABS.findIndex((t) => t.key === tab);
    if (Math.abs(pageX.current - i * pageW) < pageW * 0.05) return; // a swipe has already brought the screen here
    heading.current = i;
    pager.current?.scrollTo({ x: i * pageW, animated: !reduceMotion() });
    const done = setTimeout(() => {
      if (heading.current === i) heading.current = null;
    }, 600);
    return () => clearTimeout(done);
  }, [tab, pageW]);
  const onPage = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!pageW) return;
    pageX.current = e.nativeEvent.contentOffset.x;
    const at = pageX.current / pageW;
    const i = Math.round(at);
    if (Math.abs(at - i) > 0.03) return; // between two screens
    if (heading.current != null) {
      if (heading.current === i) heading.current = null;
      return;
    }
    const t = TABS[i]?.key;
    if (t && t !== tab) {
      haptic.select();
      setTab(t);
    }
  };

  // Push token → database, so "confirmed" and "chauffeur on the way" reach this phone.
  // Asked after the first booking exists, when the reason is obvious to the rider.
  useEffect(() => {
    if (!me || !userId || pushDone.current || Platform.OS === 'web' || rides.length === 0) return;
    pushDone.current = true;
    (async () => {
      try {
        const { status } = await Notifications.requestPermissionsAsync();
        if (status !== 'granted') return;
        const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
        const token = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
        await registerPush(token.data);
      } catch (e) {
        console.log('PUSH ERROR', e instanceof Error ? e.message : String(e));
      }
    })();
  }, [me, userId, rides.length]);

  // Tapping a push opens that ride; coming back to the app refreshes
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const openFromPush = (resp: Notifications.NotificationResponse | null) => {
      const id = Number((resp?.notification.request.content.data as { rideId?: string } | undefined)?.rideId);
      if (!id) return;
      refresh().then((list) => {
        const r = list.find((x) => x.id === id);
        if (r) {
          setTab('rides');
          setOpen(r);
        }
      });
    };
    Notifications.getLastNotificationResponseAsync().then(openFromPush).catch(() => {});
    const sub = Notifications.addNotificationResponseReceivedListener(openFromPush);
    const received = Notifications.addNotificationReceivedListener(() => refresh());
    const app = AppState.addEventListener('change', (s) => s === 'active' && refresh());
    return () => {
      sub.remove();
      received.remove();
      app.remove();
    };
  }, [refresh]);

  // A tap on the ride on the lock screen (pacificeliterides://ride/<id>) opens that ride
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const openLink = (url: string | null) => {
      const id = rideIdFromLink(url);
      if (!id) return;
      refresh().then((list) => {
        const r = list.find((x) => x.id === id);
        if (r) {
          setTab('rides');
          setOpen(r);
        }
      });
    };
    Linking.getInitialURL().then(openLink).catch(() => {});
    const sub = Linking.addEventListener('url', (e) => openLink(e.url));
    return () => sub.remove();
  }, [refresh]);

  // website layout: My rides always shows a ride beside the list — the next one, or the latest
  useEffect(() => {
    if (!desktop || tab !== 'rides' || open || rides.length === 0) return;
    const t = (r: Ride) => new Date(r.ride_datetime || r.created_at).getTime();
    const ahead = rides.filter((r) => isUpcoming(r)).sort((a, b) => t(a) - t(b));
    setOpen(ahead[0] || [...rides].sort((a, b) => t(b) - t(a))[0]);
  }, [desktop, tab, open, rides]);

  if (me === undefined) {
    // the outline of the first screen instead of a spinner
    return (
      <View style={{ flex: 1, backgroundColor: C.bg, paddingTop: insets.top + 24, paddingHorizontal: 20 }} accessibilityLabel="Loading">
        <Bone w="44%" h={12} />
        <Bone w="72%" h={34} r={10} style={{ marginTop: 14 }} />
        <Bone w="100%" h={58} r={29} style={{ marginTop: 26, marginBottom: 28 }} />
        <RideBones />
        <RideBones />
      </View>
    );
  }
  if (me === null) {
    return (
      <View style={[styles.center, { padding: 28 }]}>
        <Medal icon="info" />
        <Text style={styles.lostTitle}>We could not load your account</Text>
        <Text style={styles.lostText}>Check your connection and try again, or sign in once more.</Text>
        <GoldButton label="Try again" onPress={reloadMe} style={{ alignSelf: 'stretch', marginTop: 26 }} />
        <Tap style={{ marginTop: 8, height: 44, justifyContent: 'center' }} onPress={() => supabase.auth.signOut()} accessibilityRole="button">
          <Text style={{ color: C.goldText, fontWeight: '600', fontSize: 15 }}>Sign out</Text>
        </Tap>
      </View>
    );
  }

  const upcoming = rides.filter((r) => isUpcoming(r)).length;
  const bookAgain = (r: Ride): Prefill => ({
    pickup: r.pickup || '',
    dropoff: r.dropoff || '',
    stops: r.stops,
    tripType: r.trip_type === 'Hourly' ? 'Hourly' : 'One way',
    passengers: parseInt(r.passengers || '', 10) || undefined,
    vehicle: /sprinter/i.test(r.vehicle || '') ? 'Sprinter' : 'SUV',
    hours: r.hours || undefined,
  });
  const loginSheet = (
    <Modal visible={signIn && !userId} transparent={desktop} animationType={desktop ? 'fade' : 'slide'} presentationStyle={desktop ? undefined : 'pageSheet'} onRequestClose={() => setSignIn(false)}>
      <Dialog>
        <Login onCancel={() => setSignIn(false)} onDone={() => setSignIn(false)} />
      </Dialog>
    </Modal>
  );

  if (desktop) {
    return (
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <Backdrop hidden={tab !== 'home'} y={pageY} />
        <TopNav tab={tab} onTab={setTab} upcoming={upcoming} onBook={() => startBooking()} />
        {/* the first page stays mounted, so a half-filled booking form survives a look at My rides */}
        <DesktopHome
          me={me}
          rides={rides}
          hidden={tab !== 'home'}
          y={pageY}
          onOpen={showRide}
          onPrefill={startBooking}
          form={
            <BookScreen
              embedded
              key={form.key}
              me={me}
              prefill={form.prefill}
              first={rides.length === 0}
              y27={card2027(rides)}
              onClose={() => {}}
              onBooked={(id) => {
                setForm((f) => ({ key: f.key + 1, prefill: {} }));
                setTab('rides');
                reloadMe();
                refresh().then((list) => {
                  const r = list.find((x) => x.id === id);
                  if (r) setOpen(r);
                });
              }}
            />
          }
        />
        {tab === 'rides' && (
          <Fade>
            <DesktopRides
              empty={rides.length === 0}
              list={<RidesScreen rides={rides} refreshing={refreshing} onRefresh={refresh} onOpen={setOpen} onBook={() => startBooking()} onSignIn={userId ? undefined : () => setSignIn(true)} selectedId={open?.id} />}
              detail={open ? <RideScreen embedded key={open.id} ride={open} onClose={() => setOpen(null)} onChanged={refresh} onBookAgain={(r) => startBooking(bookAgain(r))} /> : null}
            />
          </Fade>
        )}
        {tab === 'account' && (
          <Fade>
            <DesktopAccount narrow={!(userId && me.id)}>
              {userId && me.id ? <AccountScreen key={me.id} me={me} onSaved={reloadMe} wide /> : <GuestAccount onSignIn={() => setSignIn(true)} />}
            </DesktopAccount>
          </Fade>
        )}
        {loginSheet}
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView
        ref={pager}
        horizontal
        pagingEnabled
        bounces={false}
        directionalLockEnabled
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={16}
        onScroll={onPage}
        onMomentumScrollEnd={onPage}
        onLayout={(e) => {
          setPageW(e.nativeEvent.layout.width);
          setPageH(e.nativeEvent.layout.height);
        }}
        style={{ flex: 1 }}
      >
        {/* an array, not a fragment: the browser build wraps every child of a paged row as one page */}
        {pageW > 0 && pageH > 0
          ? [
            <View key="home" style={page}>
              <HomeScreen me={me} rides={rides} refreshing={refreshing} onRefresh={refresh} onBook={(p) => setBooking(p || {})} onOpen={setOpen} />
            </View>,
            <View key="rides" style={page}>
              <RidesScreen rides={rides} loading={!!userId && !loaded} refreshing={refreshing} onRefresh={refresh} onOpen={setOpen} onBook={() => setBooking({})} onBookAgain={(r) => setBooking(bookAgain(r))} onSignIn={userId ? undefined : () => setSignIn(true)} />
            </View>,
            <View key="account" style={page}>
              {userId && me.id ? <AccountScreen key={me.id} me={me} onSaved={reloadMe} /> : <GuestAccount onSignIn={() => setSignIn(true)} />}
            </View>,
          ]
          : null}
      </ScrollView>
      {/* the tab bar floats over the content: a glass pill */}
      <View style={[styles.tabs, { bottom: Math.max(insets.bottom - 8, 14) }]} accessibilityRole="tablist">
        <BlurView intensity={40} tint="dark" style={StyleSheet.absoluteFill} />
        <View style={[StyleSheet.absoluteFill, { backgroundColor: C.bar }]} />
        {TABS.map((t) => {
          const on = tab === t.key;
          return (
            <Tap key={t.key} style={styles.tab} to={0.9} feedback={on ? null : 'select'} onPress={() => setTab(t.key)} accessibilityRole="tab" accessibilityLabel={t.key === 'rides' && upcoming > 0 ? `${t.label}, ${upcoming} upcoming` : t.label} accessibilityState={{ selected: on }}>
              <View>
                <Bounce on={on}>
                  <Icon name={t.icon} color={on ? C.goldHi : C.muted} />
                </Bounce>
                {t.key === 'rides' && upcoming > 0 ? (
                  <View style={styles.tabBadge}>
                    <Text style={styles.tabBadgeText}>{upcoming}</Text>
                  </View>
                ) : null}
              </View>
              <Text style={[styles.tabText, on && styles.tabTextOn]}>{t.label}</Text>
            </Tap>
          );
        })}
      </View>
      {loginSheet}
      <Modal visible={!!booking} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setBooking(null)}>
        {booking && (
          <Column>
          <BookScreen
            me={me}
            prefill={booking}
            first={rides.length === 0}
              y27={card2027(rides)}
            onClose={() => setBooking(null)}
            onBooked={() => {
              setBooking(null);
              setTab('rides');
              reloadMe();
              refresh();
            }}
          />
          </Column>
        )}
      </Modal>
      <Modal visible={!!open} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setOpen(null)}>
        {open && (
          <Column>
          <RideScreen
            ride={open}
            onClose={() => setOpen(null)}
            onChanged={refresh}
            onBookAgain={(r) => {
              setOpen(null);
              setBooking(bookAgain(r));
            }}
          />
          </Column>
        )}
      </Modal>
    </View>
  );
}

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  // the heading font ships inside the app; if it ever fails to load, headings fall back to the system font
  const [fontsReady, fontsError] = useFonts({ CormorantGaramond_600SemiBold });
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);
  const ready = session !== undefined && (fontsReady || !!fontsError);
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      {/* each screen keeps clear of the status bar itself: the home photo runs under it */}
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        {ready ? (
          <Column>
            <Main session={session!} />
          </Column>
        ) : (
          <View style={styles.center}>
            <ActivityIndicator color={C.gold} />
          </View>
        )}
      </View>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg },
  tabs: { position: 'absolute', left: 24, right: 24, height: 64, borderRadius: 32, overflow: 'hidden', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', borderWidth: 1, borderColor: C.lineHi },
  tab: { minWidth: 88, height: 52, alignItems: 'center', justifyContent: 'center', gap: 3 },
  tabText: { fontSize: 11, fontWeight: '500', color: C.muted },
  tabTextOn: { color: C.goldHi, fontWeight: '600' },
  tabBadge: { position: 'absolute', top: -5, right: -14, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: C.goldHi, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  tabBadgeText: { fontSize: 11, fontWeight: '700', color: C.onGold },
  lostTitle: { ...T.h2, textAlign: 'center', marginTop: 18 },
  lostText: { ...T.body, color: C.muted, textAlign: 'center', marginTop: 10 },
});
