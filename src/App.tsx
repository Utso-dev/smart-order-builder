import { useState } from 'react';
import type { ChatTurnMessage, SalesAssistantResult } from './assistant/geminiService';
import { BuilderPanel } from './components/BuilderPanel';
import { CartPanel } from './components/CartPanel';
import { OrdersHistoryModal } from './components/OrdersHistoryModal';
import { PricePreviewCard } from './components/PricePreviewCard';
import { SalesAssistant } from './components/SalesAssistant';
import { OrderBuilderProvider } from './context/OrderBuilderContext';
import { useOrderBuilderContext } from './context/orderBuilderStore';
import type { MenuFixture, StoredOrder } from './types/domain';

interface AppProps {
  askAssistantFn?: (
    question: string,
    orders: StoredOrder[],
    menu: MenuFixture,
    history: ChatTurnMessage[],
  ) => Promise<SalesAssistantResult>;
}

function OrderBuilderShell({ askAssistantFn }: AppProps) {
  const [isOrdersOpen, setIsOrdersOpen] = useState(false);
  const {
    state,
    serverNowMs,
    expiredWhileEditing,
    violations,
    stockResult,
    actions,
  } = useOrderBuilderContext();

  if (state.loadError) {
    return (
      <main className="mx-auto max-w-3xl p-6">
        <div role="alert" className="rounded-lg bg-rose-50 p-4 text-rose-800">
          {state.loadError}
        </div>
      </main>
    );
  }

  if (!state.menu) {
    return (
      <main className="mx-auto max-w-6xl p-6 text-slate-600">
        Loading breakfast menu...
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <div>
            <h1 className="text-xl font-bold text-slate-900">
              {state.menu.productName}
            </h1>
            <p className="text-xs text-slate-500">
              Live inventory reservation · 5-minute hold · Prices in BDT
            </p>
          </div>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setIsOrdersOpen(true)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Order History ({state.orders.length})
            </button>
            <div className="text-right text-xs text-slate-500">
              <div>Cart v{state.version}</div>
              <div>
                Server time:{' '}
                {new Date(serverNowMs).toLocaleTimeString('en-GB', {
                  timeZone: 'Asia/Dhaka',
                  hour12: false,
                })}{' '}
                BDT
              </div>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl gap-6 px-4 py-6 sm:px-6 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <BuilderPanel
            menu={state.menu}
            config={state.config}
            quantity={state.quantity}
            stockResult={stockResult}
            violations={violations}
            editingItemId={state.editingItemId}
            expiredWhileEditing={expiredWhileEditing}
            isSubmitting={state.isSubmittingBuilder}
            onChangeOptionQty={actions.changeOptionQty}
            onChangeQuantity={actions.changeQuantity}
            onSubmit={() => void actions.submitBuilder()}
            onCancelEdit={actions.resetBuilder}
            onReaddExpiredEdit={() => void actions.reserveNewItem()}
            onResetBuilder={actions.resetBuilder}
          />
        </div>

        <div className="space-y-6 lg:col-span-5">
          <PricePreviewCard
            cartItems={state.cartItems}
            builderConfig={state.config}
            builderQuantity={state.quantity}
            editingItemId={expiredWhileEditing ? null : state.editingItemId}
            couponCode={state.couponCode}
            onCouponCodeChange={actions.setCouponCode}
            onServerTimeSync={actions.syncServerTime}
          />

          <CartPanel
            menu={state.menu}
            cartItems={state.cartItems}
            serverNowMs={serverNowMs}
            editingItemId={state.editingItemId}
            conflictMessage={state.conflictMessage}
            couponCode={state.couponCode}
            paymentMethod={state.paymentMethod}
            isCheckingOut={state.isCheckingOut}
            checkoutError={state.checkoutError}
            lastOrder={state.lastOrder}
            onDismissConflict={actions.dismissConflict}
            onEditItem={actions.editCartItem}
            onRemoveItem={(id) => void actions.removeCartItem(id)}
            onCouponCodeChange={actions.setCouponCode}
            onPaymentMethodChange={actions.setPaymentMethod}
            onCheckout={() => void actions.checkout()}
          />

          <SalesAssistant
            orders={state.orders}
            menu={state.menu}
            askFn={askAssistantFn}
          />
        </div>
      </main>

      <OrdersHistoryModal
        isOpen={isOrdersOpen}
        orders={state.orders}
        menu={state.menu}
        serverNowMs={serverNowMs}
        onClose={() => setIsOrdersOpen(false)}
      />
    </div>
  );
}

export function App({ askAssistantFn }: AppProps = {}) {
  return (
    <OrderBuilderProvider>
      <OrderBuilderShell askAssistantFn={askAssistantFn} />
    </OrderBuilderProvider>
  );
}

export default App;
