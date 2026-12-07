import { lazy, Suspense } from 'react';
import { useRoute } from './lib/router';
import Library from './screens/Library';

const AddWork = lazy(() => import('./screens/AddWork'));
const Reader = lazy(() => import('./screens/Reader'));
const Settings = lazy(() => import('./screens/Settings'));
const About = lazy(() => import('./screens/About'));

export default function App() {
  const route = useRoute();
  return (
    <Suspense fallback={<div className="screen-loading" />}>
      {route.name === 'library' && <Library />}
      {route.name === 'add' && <AddWork initialUrl={route.url} />}
      {route.name === 'read' && <Reader key={route.id} workId={route.id} />}
      {route.name === 'settings' && <Settings />}
      {route.name === 'about' && <About />}
    </Suspense>
  );
}
