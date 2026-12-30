declare module 'signalsmith-stretch' {
  export interface SignalsmithStretchScheduleOptions {
    output?: number;
    active?: boolean;
    input?: number;
    rate?: number;
    semitones?: number;
    tonalityHz?: number;
    formantSemitones?: number;
    formantCompensation?: boolean;
    formantBaseHz?: number;
    loopStart?: number;
    loopEnd?: number;
  }

  export interface SignalsmithStretchConfigureOptions {
    blockMs?: number | null;
    intervalMs?: number | null;
    splitComputation?: boolean;
    preset?: 'default' | 'cheaper';
  }

  export interface SignalsmithStretchNode extends AudioNode {
    inputTime: number;
    configure(config: SignalsmithStretchConfigureOptions): Promise<void>;
    latency(): Promise<number>;
    schedule(options: SignalsmithStretchScheduleOptions): Promise<void>;
    start(
      when?: number | SignalsmithStretchScheduleOptions,
      offset?: number,
      duration?: number,
      rate?: number,
      semitones?: number
    ): Promise<void>;
    stop(when?: number): Promise<void>;
    setUpdateInterval(seconds: number, callback?: (inputTime: number) => void): Promise<void>;
  }

  export interface SignalsmithStretchChannelOptions {
    numberOfInputs?: number;
    numberOfOutputs?: number;
    outputChannelCount?: number[];
  }

  export default function SignalsmithStretch(
    audioContext: AudioContext,
    channelOptions?: SignalsmithStretchChannelOptions
  ): Promise<SignalsmithStretchNode>;
}
