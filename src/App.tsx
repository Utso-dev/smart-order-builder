import { useState } from 'react';
import type { ChatTurnMessage, SalesAssistantResult } from './assistant/geminiService';
import { BuilderPanel } from './components/BuilderPanel';
import { CartPanel } from './components/CartPanel';
import { OrdersHistoryModal } from './components/OrdersHistoryModal';
import { PricePreviewCard } from './components/PricePreviewCard';
import { SalesAssistant } from './components/SalesAssistant';
import { useOrderBuilder } from './hooks/useOrderBuilder';
import type { MenuFixture, StoredOrder } from './types/domain';

interface AppProps {
  askAssistantFn?: (
    question: string,
    orders: StoredOrder[],
    menu: MenuFixture,
    history: ChatTurnMessage[],
  ) => Promise<SalesAssistantResult>;
}

export function App({ askAssistantFn }: AppProps = {}) {
  const [isOrdersOpen, setIsOrdersOpen] = useState(false);
  const {
    server,
    draft,
    ui,
    serverNowMs,
    expiredWhileEditing,
    violations,
    stockResult,
    syncServerTime,
    changeOptionQty,
    changeQuantity,
    resetBuilder,
    reserveNewItem,
    submitBuilder,
    editCartItem,
    removeCartItem,
    checkout,
    setCouponCode,
    setPaymentMethod,
    dismissConflict,
  } = useOrderBuilder();

  if (server.loadError) {
    return (
      <main className="mx-auto max-w-3xl p-6">
        <div role="alert" className="rounded-lg bg-rose-50 p-4 text-rose-800">
          {server.loadError}
        </div>
      </main>
    );
  }

  if (!server.menu) {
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
              {server.menu.productName}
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
              Order History ({server.orders.length})
            </button>
            <div className="text-right text-xs text-slate-500">
              <div>Cart v{server.version}</div>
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
            menu={server.menu}
            config={draft.config}
            quantity={draft.quantity}
            stockResult={stockResult}
            violations={violations}
            editingItemId={draft.editingItemId}
            expiredWhileEditing={expiredWhileEditing}
            isSubmitting={ui.isSubmittingBuilder}
            onChangeOptionQty={changeOptionQty}
            onChangeQuantity={changeQuantity}
            onSubmit={() => void submitBuilder()}
            onCancelEdit={resetBuilder}
            onReaddExpiredEdit={() => void reserveNewItem()}
            onResetBuilder={resetBuilder}
          />
        </div>

        <div className="space-y-6 lg:col-span-5">
          <PricePreviewCard
            cartItems={server.cartItems}
            builderConfig={draft.config}
            builderQuantity={draft.quantity}
            editingItemId={expiredWhileEditing ? null : draft.editingItemId}
            couponCode={ui.couponCode}
            onCouponCodeChange={setCouponCode}
            onServerTimeSync={syncServerTime}
          />

          <CartPanel
            menu={server.menu}
            cartItems={server.cartItems}
            serverNowMs={serverNowMs}
            editingItemId={draft.editingItemId}
            conflictMessage={ui.conflictMessage}
            couponCode={ui.couponCode}
            paymentMethod={ui.paymentMethod}
            isCheckingOut={ui.isCheckingOut}
            checkoutError={ui.checkoutError}
            lastOrder={ui.lastOrder}
            onDismissConflict={dismissConflict}
            onEditItem={editCartItem}
            onRemoveItem={(id) => void removeCartItem(id)}
            onCouponCodeChange={setCouponCode}
            onPaymentMethodChange={setPaymentMethod}
            onCheckout={() => void checkout()}
          />

          <SalesAssistant
            orders={server.orders}
            menu={server.menu}
            askFn={askAssistantFn}
          />
        </div>
      </main>

      <OrdersHistoryModal
        isOpen={isOrdersOpen}
        orders={server.orders}
        menu={server.menu}
        serverNowMs={serverNowMs}
        onClose={() => setIsOrdersOpen(false)}
      />
    </div>
  );
}

export default App;
