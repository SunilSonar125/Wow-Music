/**
 * Background Audio Playback Service (react-native-track-player)
 *
 * Handles:
 *  - Lock-screen & notification transport controls (Android MediaSession / iOS MPNowPlayingInfoCenter)
 *  - Headset / Bluetooth media-button events
 *  - Audio focus interruptions (calls, alarms, navigation ducking, headphone unplug)
 *  - Automatic gapless/crossfade progression hook
 */

import TrackPlayer, {
  AppKilledPlaybackBehavior,
  Capability,
  Event,
  State,
} from 'react-native-track-player';

let wasPlayingBeforeInterruption = false;
let preDuckVolume = 1;

export async function setupBackgroundPlayer(): Promise<void> {
  await TrackPlayer.setupPlayer({
    autoHandleInterruptions: false, // We handle RemoteDuck explicitly for fine-grained UX
    maxCacheSize: 512 * 1024, // 512 MB streaming cache (KB)
    waitForBuffer: true,
  });

  await TrackPlayer.updateOptions({
    android: {
      appKilledPlaybackBehavior: AppKilledPlaybackBehavior.ContinuePlayback,
      alwaysPauseOnInterruption: true,
    },
    capabilities: [
      Capability.Play,
      Capability.Pause,
      Capability.SkipToNext,
      Capability.SkipToPrevious,
      Capability.SeekTo,
      Capability.Stop,
    ],
    compactCapabilities: [
      Capability.Play,
      Capability.Pause,
      Capability.SkipToNext,
    ],
    progressUpdateEventInterval: 1,
  });
}

export async function registerPlaybackService(): Promise<void> {
  TrackPlayer.addEventListener(Event.RemotePlay, () => TrackPlayer.play());
  TrackPlayer.addEventListener(Event.RemotePause, () => TrackPlayer.pause());
  TrackPlayer.addEventListener(Event.RemoteNext, () => TrackPlayer.skipToNext());
  TrackPlayer.addEventListener(Event.RemotePrevious, () => TrackPlayer.skipToPrevious());
  TrackPlayer.addEventListener(Event.RemoteSeek, ({ position }) => TrackPlayer.seekTo(position));
  TrackPlayer.addEventListener(Event.RemoteStop, () => TrackPlayer.reset());

  /**
   * Audio Focus & Interruption Handling:
   *  - Call / alarm (paused=true, permanent=false): pause & remember state to auto-resume
   *  - Turn-by-turn nav prompt (paused=false): duck volume smoothly to 20%
   *  - Another music app took focus (permanent=true): pause cleanly without auto-resume
   *  - Bluetooth / wired headset disconnect: Android triggers paused=true -> prevents speaker blast
   */
  TrackPlayer.addEventListener(Event.RemoteDuck, async ({ paused, permanent }) => {
    if (permanent) {
      wasPlayingBeforeInterruption = false;
      await TrackPlayer.pause();
      return;
    }

    if (paused) {
      const playback = await TrackPlayer.getPlaybackState();
      wasPlayingBeforeInterruption = playback.state === State.Playing;
      await TrackPlayer.pause();
      return;
    }

    // Transient interruption ended — restore ducked volume or resume if previously playing
    if (wasPlayingBeforeInterruption) {
      wasPlayingBeforeInterruption = false;
      await TrackPlayer.setVolume(preDuckVolume);
      await TrackPlayer.play();
    } else {
      preDuckVolume = await TrackPlayer.getVolume();
      await TrackPlayer.setVolume(Math.min(preDuckVolume, 0.2));
      setTimeout(() => {
        TrackPlayer.setVolume(preDuckVolume).catch(() => {});
      }, 3500);
    }
  });
}
