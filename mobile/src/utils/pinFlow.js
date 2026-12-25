// mobile/src/utils/pinFlow.js
// withTxnPin(call): run a money action that may need the transaction PIN.
//   call(txnPin) must send the request (put txnPin in the body). The first try goes without a PIN; if the server says a PIN is needed,
//   the PIN host (components/pin/PinHost) asks for it (or walks the user through creating one) and the call is retried.
// A user who closes the prompt gets an error with `.cancelled = true`: callers should stay silent for it.
let host = null;
export const registerPinHost = (h) => { host = h; return () => { if (host === h) host = null; }; };

const cancelled = () => Object.assign(new Error('cancelled'), { cancelled: true });

export const withTxnPin = async (call) => {
  let pin;
  for (let i = 0; i < 6; i += 1) {
    try {
      return await call(pin);
    } catch (e) {
      const code = e?.code;
      if (!host) throw e;
      if (code === 'TXN_PIN_NOT_SET') {
        const created = await host.createTxnPin();
        if (!created) throw cancelled();
        pin = created;
      } else if (code === 'TXN_PIN_REQUIRED' || code === 'TXN_PIN_INVALID') {
        const entered = await host.askTxnPin({ wrong: code === 'TXN_PIN_INVALID', attemptsLeft: e?.details?.attemptsLeft });
        if (!entered) throw cancelled();
        pin = entered;
      } else {
        throw e;
      }
    }
  }
  throw new Error('Too many attempts');
};

export const openPinManager = (kind) => (host ? host.manage(kind) : Promise.resolve(false));
