import { useState } from 'react';
import type { ChatTurnMessage, SalesAssistantResult } from './assistant/geminiService';
import { BuilderPanel } from './components/BuilderPanel';
import { CartPanel } from './components/CartPanel';
import { ShoppingBagIcon } from './components/Icons';
import { OrdersPage } from './components/OrdersPage';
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

function getDhakaHour(nowMs: number): number {
  const hourStr = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Dhaka',
    hour: '2-digit',
    hour12: false,
  }).format(new Date(nowMs));
  return Number.parseInt(hourStr, 10) % 24;
}

export function App({ askAssistantFn }: AppProps = {}) {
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

  const [activePage, setActivePage] = useState<'builder' | 'orders'>('builder');

  if (server.loadError) {
    return (
      <main className="mx-auto max-w-4xl p-6">
        <div className="rounded-2xl border border-rose-300 bg-[#fdecec] p-4 text-sm text-[#b42318]">
          {server.loadError}
        </div>
      </main>
    );
  }

  if (!server.menu) {
    return (
      <main className="mx-auto max-w-6xl p-6 text-[#6b6e66]">
        Loading breakfast menu...
      </main>
    );
  }

  const activeCartCount = server.cartItems.filter(
    (item) => item.status === 'active',
  ).length;
  const isMorning = getDhakaHour(serverNowMs) < 11;

  const handleGoToCart = () => {
    setActivePage('builder');
    window.requestAnimationFrame(() => {
      document
        .getElementById('cart-panel')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  return (
    <div className="min-h-screen bg-[#f6f3eb] pb-20 text-[#171a16]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-xl focus:bg-[#14452f] focus:px-4 focus:py-2 focus:text-xs focus:font-semibold focus:text-white focus:shadow-lg"
      >
        Skip to main content
      </a>

      <header className="sticky top-0 z-30 border-b border-[#e5e0d4] bg-[#fbf9f3]/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#14452f] text-xs font-bold text-white"
            >
              SB
            </span>
            <div>
              <div className="text-sm font-bold text-[#171a16]">
                Smart Order Builder
              </div>
              <p className="text-[11px] text-[#6b6e66]">
                Breakfast POS, shared reservations &amp; sales assistant
              </p>
            </div>
          </div>

          <nav
            aria-label="Primary views"
            className="flex items-center rounded-xl border border-[#e5e0d4] bg-[#f1ede3] p-0.5"
          >
            <button
              type="button"
              aria-current={activePage === 'builder' ? 'page' : undefined}
              onClick={() => setActivePage('builder')}
              className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                activePage === 'builder'
                  ? 'bg-white text-[#171a16] shadow-xs'
                  : 'text-[#6b6e66] hover:text-[#171a16]'
              }`}
            >
              Menu Builder
            </button>
            <button
              type="button"
              aria-label={`Order History (${server.orders.length})`}
              aria-current={activePage === 'orders' ? 'page' : undefined}
              onClick={() => setActivePage('orders')}
              className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                activePage === 'orders'
                  ? 'bg-white text-[#171a16] shadow-xs'
                  : 'text-[#6b6e66] hover:text-[#171a16]'
              }`}
            >
              Orders ({server.orders.length})
            </button>
          </nav>

          <div className="flex items-center gap-2.5">
            <div className="hidden items-center gap-2 rounded-full border border-[#e5e0d4] bg-white px-3 py-1 text-[11px] text-[#6b6e66] sm:flex">
              <span className="h-2 w-2 rounded-full bg-[#14452f]" />
              <span>
                Dhaka ·{' '}
                {new Date(serverNowMs).toLocaleTimeString('en-GB', {
                  timeZone: 'Asia/Dhaka',
                  hour12: false,
                })}
              </span>
              <span className="rounded-md bg-[#f3ead8] px-1.5 py-0.5 text-[10px] font-semibold text-[#7a5d1c]">
                {isMorning ? 'Pre-11:00' : 'Post-11:00'}
              </span>
              <span>v{server.version}</span>
            </div>

            <button
              type="button"
              onClick={handleGoToCart}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#14452f] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0e3423]"
            >
              <ShoppingBagIcon />
              <span>Cart ({activeCartCount})</span>
            </button>
          </div>
        </div>
      </header>

      {activePage === 'builder' ? (
        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto grid max-w-6xl items-start gap-6 px-4 py-6 outline-none sm:px-6 lg:grid-cols-12"
        >
          <div className="lg:col-span-7">
            <BuilderPanel
              menu={server.menu}
              config={draft.config}
              quantity={draft.quantity}
              stockResult={stockResult}
              editingItemId={draft.editingItemId}
              expiredWhileEditing={expiredWhileEditing}
              onChangeOptionQty={changeOptionQty}
              onChangeQuantity={changeQuantity}
              onResetBuilder={resetBuilder}
            />
          </div>

          <div className="space-y-4 lg:sticky lg:top-20 lg:col-span-5">
            <PricePreviewCard
              menu={server.menu}
              cartItems={server.cartItems}
              builderConfig={draft.config}
              builderQuantity={draft.quantity}
              editingItemId={expiredWhileEditing ? null : draft.editingItemId}
              expiredWhileEditing={expiredWhileEditing}
              violations={violations}
              stockResult={stockResult}
              isSubmitting={ui.isSubmittingBuilder}
              couponCode={ui.couponCode}
              onCouponCodeChange={setCouponCode}
              onServerTimeSync={syncServerTime}
              onSubmit={() => void submitBuilder()}
              onCancelEdit={resetBuilder}
              onReaddExpiredEdit={() => void reserveNewItem()}
            />

            <CartPanel
              menu={server.menu}
              orders={server.orders}
              cartItems={server.cartItems}
              editingItemId={draft.editingItemId}
              serverNowMs={serverNowMs}
              couponCode={ui.couponCode}
              paymentMethod={ui.paymentMethod}
              isCheckingOut={ui.isCheckingOut}
              conflictMessage={ui.conflictMessage}
              checkoutError={ui.checkoutError}
              lastOrder={ui.lastOrder}
              onDismissConflict={dismissConflict}
              onEditItem={editCartItem}
              onRemoveItem={(id) => void removeCartItem(id)}
              onCouponCodeChange={setCouponCode}
              onPaymentMethodChange={setPaymentMethod}
              onCheckout={() => void checkout()}
            />
          </div>
        </main>
      ) : (
        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto max-w-6xl px-4 py-6 outline-none sm:px-6"
        >
          <OrdersPage orders={server.orders} serverNowMs={serverNowMs} />
        </main>
      )}

      <SalesAssistant
        orders={server.orders}
        menu={server.menu}
        askFn={askAssistantFn}
      />
    </div>
  );
}

export default App;
