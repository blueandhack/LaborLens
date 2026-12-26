// The same loaders power navigation prefetch, client routes and prerendering.
export const researchLoaders = {
  '/processing-times': () => import('./components/ProcessingTimesView'),
  '/visa-bulletin': () => import('./components/VisaBulletinView'),
  '/map': () => import('./components/MapView'),
  '/h1b-approvals': () => import('./components/UscisView'),
  '/i140': () => import('./components/I140View'),
  '/h1b-lottery': () => import('./components/H1bLotteryView'),
  '/h1b-lottery-odds': () => import('./components/LotteryForecastView'),
  '/wages': () => import('./components/WageLevelsView'),
};
