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
  const builder = useOrderBuilder();

  if (builder.loadError) {
    return (
      <main className="mx-auto max-w-3xl p-6">
        <div role="alert" className="rounded-lg bg-rose-50 p-4 text-rose-800">
          {builder.loadError}
        </div>
      </main>
    );
  }

  if (!builder.menu) {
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
              {builder.menu.productName}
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
              Order History ({builder.orders.length})
            </button>
            <div className="text-right text-xs text-slate-500">
              <div>Cart v{builder.version}</div>
              <div>
                Server time:{' '}
                {new Date(builder.serverNowMs).toLocaleTimeString('en-GB', {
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
            menu={builder.menu}
            config={builder.config}
            quantity={builder.quantity}
            stockResult={builder.stockResult}
            violations={builder.violations}
            editingItemId={builder.editingItemId}
            expiredWhileEditing={builder.expiredWhileEditing}
            isSubmitting={builder.isSubmittingBuilder}
            onChangeOptionQty={builder.changeOptionQty}
            onChangeQuantity={builder.changeQuantity}
            onSubmit={() => void builder.submitBuilder()}
            onCancelEdit={builder.resetBuilder}
            onReaddExpiredEdit={() => void builder.reserveNewItem()}
            onResetBuilder={builder.resetBuilder}
          />
        </div>

        <div className="space-y-6 lg:col-span-5">
          <PricePreviewCard
            cartItems={builder.cartItems}
            builderConfig={builder.config}
            builderQuantity={builder.quantity}
            editingItemId={
              builder.expiredWhileEditing ? null : builder.editingItemId
            }
            couponCode={builder.couponCode}
            onCouponCodeChange={builder.setCouponCode}
            onServerTimeSync={builder.syncServerTime}
          />

          <CartPanel
            menu={builder.menu}
            cartItems={builder.cartItems}
            serverNowMs={builder.serverNowMs}
            editingItemId={builder.editingItemId}
            conflictMessage={builder.conflictMessage}
            couponCode={builder.couponCode}
            paymentMethod={builder.paymentMethod}
            isCheckingOut={builder.isCheckingOut}
            checkoutError={builder.checkoutError}
            lastOrder={builder.lastOrder}
            onDismissConflict={builder.dismissConflict}
            onEditItem={builder.editCartItem}
            onRemoveItem={(id) => void builder.removeCartItem(id)}
            onCouponCodeChange={builder.setCouponCode}
            onPaymentMethodChange={builder.setPaymentMethod}
            onCheckout={() => void builder.checkout()}
          />

          <SalesAssistant
            orders={builder.orders}
            menu={builder.menu}
            askFn={askAssistantFn}
          />
        </div>
      </main>

      <OrdersHistoryModal
        isOpen={isOrdersOpen}
        orders={builder.orders}
        menu={builder.menu}
        serverNowMs={builder.serverNowMs}
        onClose={() => setIsOrdersOpen(false)}
      />
    </div>
  );
}

export default App;
