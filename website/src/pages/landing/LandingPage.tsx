import { HeroSection } from './sections/HeroSection'
import { BotsSection } from './sections/BotsSection'
import { ManyBotsSection } from './sections/ManyBotsSection'
import { ClosingSections } from './sections/ClosingSections'
import { DownloadSection } from '../../widgets/download/DownloadSection'

/** The page as a series of claims, each followed by its proof. */
export function LandingPage() {
  return (
    <>
      <HeroSection />
      <BotsSection />
      <ManyBotsSection />
      <ClosingSections />
      <DownloadSection />
    </>
  )
}
