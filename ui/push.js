const path = '/api/operator-alerts/push';

class PushPanelError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function request(suffix, method = 'GET', body) {
  const response = await fetch(`${path}/${suffix}`, {
    method,
    credentials: 'same-origin',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'error',
  });
  if (response.status === 401 || response.status === 403) {
    throw new PushPanelError(
      'A paired Present Auth device session is required. Manage credentials in Present Auth or run total-recall alerts push-subscribe --credential <AUTH_NAME>.',
      response.status,
    );
  }
  if (!response.ok) throw new PushPanelError(`Web Push request refused (HTTP ${response.status}).`, response.status);
  return response.json();
}

function keyBytes(encoded) {
  return Uint8Array.from(atob(encoded.replaceAll('-', '+').replaceAll('_', '/')), char => char.charCodeAt(0));
}

async function pushManager() {
  if (window.pushManager) return window.pushManager;
  const registration = await navigator.serviceWorker?.getRegistration();
  if (!registration?.active || !registration.pushManager) throw new PushPanelError('Open this page in an installed app that supports notifications.');
  return registration.pushManager;
}

class PushPanel extends HTMLElement {
  connectedCallback() {
    if (this.shadowRoot) return;
    this.attachShadow({ mode: 'open' }).innerHTML = `
      <style>
        :host { display: block; font: inherit; color: inherit; }
        form { display: grid; gap: .75rem; }
        p { margin: 0; font-size: .9rem; opacity: .85; }
        button { box-sizing: border-box; min-height: 44px; font: inherit; justify-self: start; }
        output { overflow-wrap: anywhere; }
      </style>
      <form>
        <p>Uses your active Present Auth device session. Manage paired credentials in Present Auth or via <code>total-recall alerts push-subscribe --credential &lt;AUTH_NAME&gt;</code>.</p>
        <button type="submit"></button>
        <output role="status" aria-live="polite"></output>
      </form>`;
    const form = this.shadowRoot.querySelector('form');
    const button = form.querySelector('button');
    const output = form.querySelector('output');
    button.textContent = this.constructor.label;
    form.addEventListener('submit', async event => {
      event.preventDefault();
      button.disabled = true;
      output.textContent = '';
      try {
        output.textContent = await this.perform(button);
      } catch (error) {
        output.textContent = error instanceof PushPanelError ? error.message : 'The browser could not complete the notification request.';
      } finally {
        button.disabled = false;
      }
    });
  }
}

class PushKeyPanel extends PushPanel {
  static label = 'Get public key';
  async perform() {
    return (await request('key')).public_key;
  }
}

class SubscribePanel extends PushPanel {
  static label = 'Prepare notifications';
  async perform(button) {
    if (!this.subscribePrepared) {
      const { public_key } = await request('key');
      const manager = await pushManager();
      const key = keyBytes(public_key);
      const current = await manager.getSubscription();
      if (current) {
        const enrolledKey = new Uint8Array(current.options.applicationServerKey);
        if (enrolledKey.length !== key.length || enrolledKey.some((byte, index) => byte !== key[index])) {
          throw new PushPanelError('Remove the current subscription before enabling notifications again.');
        }
        await request('subscriptions', 'POST', current.toJSON());
        return 'Notifications enabled.';
      }
      this.subscribePrepared = { manager, key };
      button.textContent = 'Enable notifications';
      return 'Select Enable notifications to grant permission.';
    }
    const { manager, key } = this.subscribePrepared;
    this.subscribePrepared = null;
    button.textContent = this.constructor.label;
    // The browser permission request starts directly in the operator gesture.
    const subscription = await manager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    await request('subscriptions', 'POST', subscription.toJSON());
    return 'Notifications enabled.';
  }
}

class UnsubscribePanel extends PushPanel {
  static label = 'Disable notifications';
  async perform() {
    const manager = await pushManager();
    const subscription = await manager.getSubscription();
    if (!subscription) return 'This browser has no active subscription.';
    const endpoint = new TextEncoder().encode(new URL(subscription.endpoint).href);
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', endpoint));
    const id = Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('');
    let removed = true;
    try {
      await request(`subscriptions/${id}`, 'DELETE');
    } catch (error) {
      if (error.status !== 404) throw error;
      removed = false;
    }
    if (!await subscription.unsubscribe()) throw new PushPanelError('The browser could not clear the subscription.');
    return removed ? 'Notifications disabled.' : 'Browser notifications disabled. The server did not confirm removal.';
  }
}

for (const [tag, panel] of [
  ['tr-operator-alerts-push-key', PushKeyPanel],
  ['tr-operator-alerts-push-subscribe', SubscribePanel],
  ['tr-operator-alerts-push-unsubscribe', UnsubscribePanel],
]) {
  if (!customElements.get(tag)) customElements.define(tag, panel);
}
