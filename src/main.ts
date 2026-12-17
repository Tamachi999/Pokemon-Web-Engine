import './app/styles.css';
import { StudioApp } from './app/StudioApp';

const root = document.querySelector<HTMLDivElement>('#app');
if (root) {
  new StudioApp(root).start();
}
