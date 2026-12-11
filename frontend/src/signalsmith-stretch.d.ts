declare module 'signalsmith-stretch' {
  const create: (ctx: BaseAudioContext, options?: AudioWorkletNodeOptions) => Promise<AudioNode>;
  export default create;
}
