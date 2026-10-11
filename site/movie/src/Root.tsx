import { Composition } from 'remotion'
import { PerfCurve } from './PerfCurve'

export const RemotionRoot: React.FC = () => (
  <Composition id="PerfCurve" component={PerfCurve} durationInFrames={270} fps={30} width={1280} height={720} />
)
