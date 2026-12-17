import './app/styles.css';
import { StudioApp } from './app/StudioApp';

const root = document.querySelector<HTMLDivElement>('#app');
if (root) {
  const app = new StudioApp(root);
  void app.start().catch((error: unknown) => {
    console.error('No se pudo iniciar el estudio:', error);
    const message = document.createElement('p');
    message.className = 'fatal-error';
    message.textContent = 'No se pudo iniciar el estudio. Recarga la página o revisa la consola.';
    root.append(message);
  });
}
