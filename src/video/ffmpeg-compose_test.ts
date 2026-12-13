import { assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  buildAudioOverBlack,
  buildSignDisplay,
  buildTitleCard,
  buildSilence,
  concatCmd,
  NOTO_LINEAR_A_FONT,
} from "./ffmpeg-compose.ts";

Deno.test("NOTO_LINEAR_A_FONT points to system font", () => {
  assertEquals(
    NOTO_LINEAR_A_FONT,
    "/System/Library/Fonts/Supplemental/NotoSansLinearA-Regular.ttf",
  );
});

Deno.test("buildAudioOverBlack includes audio input and output path", () => {
  const args = buildAudioOverBlack({
    audioPath: "/tmp/seg_0000.aiff",
    position: 0,
    outputPath: "/tmp/seg_0000.mp4",
    width: 1920,
    height: 1080,
  });
  // First -i is lavfi color source; second -i is the audio file.
  const firstI = args.indexOf("-i");
  const secondI = args.indexOf("-i", firstI + 1);
  assertEquals(args[secondI + 1], "/tmp/seg_0000.aiff");
  assertEquals(args[args.length - 1], "/tmp/seg_0000.mp4");
});

Deno.test("buildSignDisplay filter string includes drawtext and font path", () => {
  const args = buildSignDisplay({
    sign: "𐝫",
    audioPath: "/tmp/seg_0001.aiff",
    outputPath: "/tmp/seg_0001.mp4",
    width: 1920,
    height: 1080,
  });
  const argsStr = args.join(" ");
  assertStringIncludes(argsStr, "drawtext");
  assertStringIncludes(argsStr, NOTO_LINEAR_A_FONT);
  assertStringIncludes(argsStr, "𐝫");
});

Deno.test("buildTitleCard includes drawtext with provided text", () => {
  const args = buildTitleCard({
    text: "Episode 1",
    durationSecs: 3,
    outputPath: "/tmp/title.mp4",
    width: 1920,
    height: 1080,
  });
  assertStringIncludes(args.join(" "), "drawtext");
  assertStringIncludes(args.join(" "), "Episode 1");
});

Deno.test("buildSilence produces output at correct path with duration", () => {
  const args = buildSilence({
    durationSecs: 3,
    outputPath: "/tmp/silence.mp4",
    width: 1920,
    height: 1080,
  });
  assertStringIncludes(args.join(" "), "3");
  assertEquals(args[args.length - 1], "/tmp/silence.mp4");
});

Deno.test("concatCmd produces concat demuxer args", () => {
  const args = concatCmd({
    segmentPaths: ["/tmp/a.mp4", "/tmp/b.mp4", "/tmp/c.mp4"],
    listPath: "/tmp/concat.txt",
    outputPath: "/tmp/final.mp4",
  });
  assertStringIncludes(args.join(" "), "concat");
  assertEquals(args[args.length - 1], "/tmp/final.mp4");
});

Deno.test("a voice segment is placed at its speaker's position and encoded in the episode's audio format", () => {
  const args = buildAudioOverBlack({
    audioPath: "/tmp/seg_0006.wav",
    position: -1,
    outputPath: "/tmp/seg_0006.mp4",
    width: 1920,
    height: 1080,
  });
  const af = args[args.indexOf("-af") + 1];
  assertEquals(af, "aformat=channel_layouts=mono,pan=stereo|c0=1.000000*c0|c1=0.000000*c0");
  assertEquals(args[args.indexOf("-ac") + 1], "2");
  assertEquals(args[args.indexOf("-ar") + 1], "48000");
});

Deno.test("two positions give two different filters for the same take", () => {
  const at = (position: number) => buildAudioOverBlack({
    audioPath: "/tmp/a.wav", position, outputPath: "/tmp/a.mp4", width: 1920, height: 1080,
  }).join(" ");
  assertEquals(at(-0.4) === at(0.4), false);
});

Deno.test("silence is generated in the same audio format as a voice segment", () => {
  const args = buildSilence({ durationSecs: 1, outputPath: "/tmp/s.mp4", width: 1920, height: 1080 });
  assertStringIncludes(args.join(" "), "anullsrc=r=48000:cl=stereo");
});
