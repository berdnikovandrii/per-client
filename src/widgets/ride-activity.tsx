// The ride on the lock screen and in the Dynamic Island (Andrii, 2026-12-23): what is happening with the ride,
// the chauffeur and the car, and the minutes to the pickup or to the chauffeur's arrival. A tap opens the ride.
//
// The component carries the 'widget' directive: Expo stringifies the whole function and renders it natively with
// SwiftUI inside the widget extension. So it must be self-contained — only its props and the @expo/ui components /
// modifiers. No imports from the app, no helpers from outside the function. Texts arrive ready from src/lib/live.ts.
// The timers have a fixed width and monospaced digits: without them the Dynamic Island stretches across the screen.
// Nothing about money is ever shown here.
import { HStack, Image, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import { font, foregroundStyle, frame, lineLimit, minimumScaleFactor, monospacedDigit, multilineTextAlignment, padding } from '@expo/ui/swift-ui/modifiers';
import type { LiveActivityEnvironment } from 'expo-widgets';

export type RideLiveProps = {
  /** "CONFIRMED", "ON THE WAY", "ARRIVED", "ON BOARD" */
  step: string;
  /** "Pickup at 11:00 PM", "Sergio is on the way", "Your chauffeur has arrived", "Enjoy the ride" */
  title: string;
  /** The pickup before the ride; "To Hard Rock Hotel" once on board */
  place: string;
  /** "Sergio · Black Suburban · 9ABC123"; '' while no chauffeur is assigned */
  car: string;
  /** The moment the countdown runs to, as an ISO string: the pickup time, or the chauffeur's arrival with traffic.
   *  '' when there is nothing to count (the chauffeur has arrived, or on board without an arrival time). */
  timerAt: string;
  /** Under the countdown: "to pickup", "arrives", "to drop-off"; beside the tick: "at the pickup", "on board" */
  note: string;
};

// `env.isStale`: the phone marks the activity as out of date when the app has not refreshed it in time
// (src/lib/live.ts sets when). A countdown would be wrong then, so it gives way to "tap to update".
// Keep comments out of the function body: the body travels to the extension as text.
export function RideActivity(props: RideLiveProps, env: LiveActivityEnvironment) {
  'widget';
  const gold = '#C8A85F';
  const muted = '#8A8A8E';
  const green = '#6FCF97';
  const stale = !!(env && env.isStale);
  const here = !stale && (props.step === 'ARRIVED' || props.step === 'ON BOARD');
  const accent = stale ? muted : here ? green : gold;
  const counting = !stale && !!props.timerAt;
  const until = counting ? new Date(props.timerAt) : new Date();
  const tick = stale ? 'arrow.clockwise' : props.step === 'ON BOARD' ? 'person.fill.checkmark' : 'checkmark.circle.fill';
  const tickColor = stale ? muted : green;
  const note = stale ? 'tap to update' : props.note;
  return {
    banner: (
      <HStack spacing={12} modifiers={[padding({ all: 14 })]}>
        <VStack alignment="leading" spacing={3} modifiers={[frame({ maxWidth: 10000, alignment: 'leading' })]}>
          <HStack spacing={5}>
            <Image systemName="car.fill" size={12} color={accent} />
            <Text modifiers={[font({ size: 11, weight: 'bold' }), foregroundStyle(accent)]}>{props.step}</Text>
            <Spacer />
          </HStack>
          <Text modifiers={[font({ size: 16, weight: 'bold' }), lineLimit(1), minimumScaleFactor(0.8)]}>{props.title}</Text>
          <Text modifiers={[font({ size: 12.5 }), foregroundStyle(muted), lineLimit(2)]}>{props.place}</Text>
          {props.car ? <Text modifiers={[font({ size: 12.5, weight: 'semibold' }), foregroundStyle(gold), lineLimit(1), minimumScaleFactor(0.8)]}>{props.car}</Text> : null}
        </VStack>
        <VStack alignment="trailing" spacing={2}>
          {counting ? (
            <Text
              date={until}
              dateStyle="timer"
              modifiers={[font({ size: 24, weight: 'bold', design: 'rounded' }), monospacedDigit(), foregroundStyle(accent), frame({ width: 104 }), multilineTextAlignment('trailing')]}
            />
          ) : (
            <Image systemName={tick} size={24} color={tickColor} />
          )}
          <Text modifiers={[font({ size: 12 }), foregroundStyle(muted)]}>{note}</Text>
        </VStack>
      </HStack>
    ),
    compactLeading: <Image systemName="car.fill" size={14} color={accent} />,
    compactTrailing: counting ? (
      <Text
        date={until}
        dateStyle="timer"
        modifiers={[font({ size: 13, weight: 'semibold' }), monospacedDigit(), foregroundStyle(accent), frame({ width: 52 }), multilineTextAlignment('trailing')]}
      />
    ) : (
      <Image systemName={tick} size={14} color={tickColor} />
    ),
    minimal: counting ? (
      <Text
        date={until}
        dateStyle="timer"
        modifiers={[font({ size: 11, weight: 'bold', design: 'rounded' }), monospacedDigit(), foregroundStyle(accent), frame({ width: 36 }), multilineTextAlignment('center'), minimumScaleFactor(0.55), lineLimit(1)]}
      />
    ) : (
      <Image systemName={tick} size={12} color={tickColor} />
    ),
    expandedLeading: (
      <VStack alignment="leading" spacing={2}>
        <Text modifiers={[font({ size: 15, weight: 'bold' }), lineLimit(1), minimumScaleFactor(0.8)]}>{props.title}</Text>
        <Text modifiers={[font({ size: 12 }), foregroundStyle(muted), lineLimit(1)]}>{props.car || props.place}</Text>
      </VStack>
    ),
    expandedTrailing: (
      <VStack alignment="trailing" spacing={2}>
        {counting ? (
          <Text
            date={until}
            dateStyle="timer"
            modifiers={[font({ size: 20, weight: 'bold', design: 'rounded' }), monospacedDigit(), foregroundStyle(accent), frame({ width: 92 }), multilineTextAlignment('trailing')]}
          />
        ) : (
          <Image systemName={tick} size={20} color={tickColor} />
        )}
        <Text modifiers={[font({ size: 11 }), foregroundStyle(muted)]}>{note}</Text>
      </VStack>
    ),
  };
}
