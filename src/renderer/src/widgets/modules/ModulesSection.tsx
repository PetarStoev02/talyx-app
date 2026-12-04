import { useLanguage } from '@shared/lib/i18n'
import { ModuleList } from './ModuleList'

/** Settings → Modules: the modules anyone can install from the latest release. */
export function ModulesSection(): React.JSX.Element {
  const t = useLanguage((s) => s.t)
  return (
    <section className="space-y-4">
      <h2 className="text-xl font-semibold text-foreground">{t('modules.title')}</h2>
      <p className="text-base">{t('modules.intro')}</p>
      <ModuleList />
    </section>
  )
}
