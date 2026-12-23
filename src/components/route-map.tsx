// The ride's route on a map you can move and zoom (2026-12-23): the line from the pickup through the stops to
// the drop-off, shown before the ride starts. Apple Maps through react-native-maps, as the live map: no key,
// no location permission. The line comes from the route-line function (src/lib/api.ts → routeLine).
import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import MapView, { Marker, Polyline } from 'react-native-maps';
import { C } from '../theme';

export type RoutePoint = { latitude: number; longitude: number };

const PADDING = { top: 34, right: 34, bottom: 34, left: 34 };

export default function RouteMap({ points }: { points: RoutePoint[] }) {
  const map = useRef<MapView>(null);
  const first = points[0];
  const last = points[points.length - 1];
  // frame the whole route once the map is there, and again when the route changes
  const key = `${points.length}:${first?.latitude}:${last?.latitude}`;
  useEffect(() => {
    const t = setTimeout(() => map.current?.fitToCoordinates(points, { edgePadding: PADDING, animated: false }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (points.length < 2) return null;
  return (
    <View style={styles.frame} accessibilityLabel="Map of the route">
      <MapView
        ref={map}
        style={StyleSheet.absoluteFill}
        initialRegion={{
          latitude: (first.latitude + last.latitude) / 2,
          longitude: (first.longitude + last.longitude) / 2,
          latitudeDelta: Math.abs(first.latitude - last.latitude) * 1.6 + 0.02,
          longitudeDelta: Math.abs(first.longitude - last.longitude) * 1.6 + 0.02,
        }}
        showsCompass={false}
        pitchEnabled={false}
        rotateEnabled={false}
        toolbarEnabled={false}
        userInterfaceStyle="dark"
      >
        <Polyline coordinates={points} strokeColor={C.goldHi} strokeWidth={4} lineCap="round" lineJoin="round" />
        <Marker coordinate={first} title="Pickup" anchor={{ x: 0.5, y: 0.5 }}>
          <View style={styles.from} />
        </Marker>
        <Marker coordinate={last} title="Drop-off" anchor={{ x: 0.5, y: 0.5 }}>
          <View style={styles.to} />
        </Marker>
      </MapView>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { height: 190, borderRadius: 16, overflow: 'hidden', backgroundColor: '#1B1B1D' },
  from: { width: 16, height: 16, borderRadius: 8, backgroundColor: '#0B0B0C', borderWidth: 3, borderColor: C.goldHi },
  to: { width: 15, height: 15, borderRadius: 3, backgroundColor: C.goldHi, borderWidth: 2, borderColor: '#0B0B0C' },
});
