// Nayku home screen widget: the song that is playing, with prev / play-pause / next.
// The function marked 'widget' is turned into a string by babel-preset-expo and runs inside
// the widget extension, so it may only use its props, its environment and the @expo/ui globals.
import { Button, HStack, Image, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  buttonStyle,
  clipShape,
  containerBackground,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  padding,
  resizable,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

export type NowPlayingProps = {
  title: string;
  artist: string;
  art: string; // file path inside the shared widgets directory, '' when there is none
  playing: boolean;
};

const NowPlaying = (props: NowPlayingProps, env: WidgetEnvironment) => {
  'widget';
  const small = env.widgetFamily === 'systemSmall';
  const artSize = small ? 56 : 112;

  const art = props.art ? (
    <Image
      uiImage={props.art}
      modifiers={[
        resizable(),
        frame({ width: artSize, height: artSize }),
        clipShape('roundedRectangle', 12),
      ]}
    />
  ) : (
    <Image
      systemName="music.note"
      size={small ? 26 : 44}
      color="#B9A6FF"
      modifiers={[frame({ width: artSize, height: artSize })]}
    />
  );

  const controls = (
    <HStack spacing={small ? 14 : 22}>
      <Button target="prev" modifiers={[buttonStyle('plain')]}>
        <Image systemName="backward.fill" size={small ? 16 : 20} color="#FFFFFF" />
      </Button>
      <Button
        target="toggle"
        onPress={() => ({ ...props, playing: !props.playing })}
        modifiers={[buttonStyle('plain')]}
      >
        <Image
          systemName={props.playing ? 'pause.fill' : 'play.fill'}
          size={small ? 22 : 26}
          color="#FFFFFF"
        />
      </Button>
      <Button target="next" modifiers={[buttonStyle('plain')]}>
        <Image systemName="forward.fill" size={small ? 16 : 20} color="#FFFFFF" />
      </Button>
    </HStack>
  );

  const texts = (
    <VStack alignment="leading" spacing={2}>
      <Text
        modifiers={[
          font({ size: small ? 13 : 16, weight: 'bold' }),
          foregroundStyle('#FFFFFF'),
          lineLimit(small ? 1 : 2),
        ]}
      >
        {props.title}
      </Text>
      <Text
        modifiers={[font({ size: small ? 11 : 13 }), foregroundStyle('#B8B0C8'), lineLimit(1)]}
      >
        {props.artist}
      </Text>
    </VStack>
  );

  const bg = [containerBackground('#16121C', 'widget'), widgetURL('nayku://')];

  if (small) {
    return (
      <VStack alignment="leading" spacing={6} modifiers={bg}>
        {art}
        {texts}
        <Spacer />
        {controls}
      </VStack>
    );
  }

  return (
    <HStack spacing={14} modifiers={bg}>
      {art}
      <VStack alignment="leading" spacing={8} modifiers={[padding({ vertical: 4 })]}>
        {texts}
        <Spacer />
        {controls}
      </VStack>
      <Spacer />
    </HStack>
  );
};

const NowPlayingWidget = createWidget<NowPlayingProps>('NowPlaying', NowPlaying, {
  title: 'Nayku',
  artist: 'Belum ada lagu',
  art: '',
  playing: false,
});

export default NowPlayingWidget;
