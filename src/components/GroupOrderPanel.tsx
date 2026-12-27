import React, { useState, useEffect } from 'react';
import { Users, Copy, Plus, Lock, RefreshCw, ShieldCheck, UtensilsCrossed } from 'lucide-react';

interface GroupOrderPanelProps {
  token: string;
  city: string;
  defaultMemberName: string;
  restaurants: any[];
  initialGroupCode?: string;
  notify: (message: string, type?: 'success' | 'error') => void;
}

export default function GroupOrderPanel({
  token,
  city,
  defaultMemberName,
  restaurants,
  initialGroupCode,
  notify
}: GroupOrderPanelProps) {
  const [groupSummary, setGroupSummary] = useState<any>(null);
  const [joinCode, setJoinCode] = useState(initialGroupCode || '');
  const [selectedRestId, setSelectedRestId] = useState('');
  const [menuDishes, setMenuDishes] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  // Friend profile for joining & adding items safely
  const [memberName, setMemberName] = useState(defaultMemberName || 'Friend');
  const [memberDiet, setMemberDiet] = useState<'veg' | 'jain' | 'eggetarian' | 'nonveg'>('veg');
  const [memberAllergens, setMemberAllergens] = useState('peanuts');

  const openRestaurants = restaurants.filter((r) => r.isOpen);

  useEffect(() => {
    if (!selectedRestId && openRestaurants.length > 0) {
      setSelectedRestId(openRestaurants[0].id);
    }
  }, [restaurants]);

  useEffect(() => {
    if (initialGroupCode) {
      loadGroup(initialGroupCode);
    }
  }, [initialGroupCode]);

  useEffect(() => {
    if (!groupSummary?.group?.code) return;
    const timer = setInterval(() => loadGroup(groupSummary.group.code, true), 4000);
    return () => clearInterval(timer);
  }, [groupSummary?.group?.code]);

  async function loadMenu(restaurantId: string) {
    try {
      const res = await fetch(`/api/restaurants/${restaurantId}/menu`);
      const data = await res.json();
      setMenuDishes(data.dishes || []);
    } catch {
      setMenuDishes([]);
    }
  }

  async function loadGroup(code: string, silent = false) {
    const clean = code.trim().toUpperCase();
    if (!clean) return;
    if (!silent) setLoading(true);
    try {
      const res = await fetch(`/api/group/${clean}`);
      const data = await res.json();
      if (!res.ok) {
        if (!silent) notify(data.error || 'Group order not found', 'error');
        return;
      }
      setGroupSummary(data);
      if (data.group?.restaurantId && menuDishes.length === 0) {
        loadMenu(data.group.restaurantId);
      }
    } catch (e: any) {
      if (!silent) notify(e.message, 'error');
    } finally {
      if (!silent) setLoading(false);
    }
  }

  async function handleCreateGroup() {
    if (!selectedRestId) {
      notify('Pick an open restaurant first.', 'error');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/group/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          restaurantId: selectedRestId,
          hostName: memberName || 'Host',
          city
        })
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error || 'Could not create group order', 'error');
        return;
      }
      setGroupSummary(data);
      setJoinCode(data.group.code);
      await loadMenu(data.group.restaurantId);
      notify(`Group order ${data.group.code} created! Share the link with friends.`, 'success');
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setLoading(false);
    }
  }

  async function handleAddDish(dishId: string) {
    if (!groupSummary?.group?.code) return;
    try {
      const res = await fetch(`/api/group/${groupSummary.group.code}/add`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          memberName: memberName.trim() || 'Friend',
          dishId,
          quantity: 1,
          diet: memberDiet,
          allergens: memberAllergens
            .split(',')
            .map((a) => a.trim().toLowerCase())
            .filter(Boolean)
        })
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error || 'Could not add item', 'error');
        return;
      }
      setGroupSummary(data);
      notify(`Added item for ${memberName.trim() || 'Friend'}!`, 'success');
    } catch (e: any) {
      notify(e.message, 'error');
    }
  }

  async function handleLockGroup() {
    if (!groupSummary?.group?.code) return;
    try {
      const res = await fetch(`/api/group/${groupSummary.group.code}/lock`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error || 'Could not lock group order', 'error');
        return;
      }
      setGroupSummary(data);
      notify('Group order locked! Split totals are finalized.', 'success');
    } catch (e: any) {
      notify(e.message, 'error');
    }
  }

  function copyShareLink() {
    if (!groupSummary?.group?.code) return;
    const url = `${window.location.origin}${window.location.pathname}?group=${groupSummary.group.code}`;
    navigator.clipboard.writeText(url);
    notify('Shareable group link copied!', 'success');
  }

  if (!groupSummary) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6 space-y-4 shadow-xl">
          <div className="flex items-center space-x-2 text-emerald-400 font-bold text-lg">
            <Users className="w-5 h-5" />
            <h2>Start a Group Order</h2>
          </div>
          <p className="text-sm text-slate-400">
            Generate a shareable link where friends add their own dishes with individual diet and allergen guardrails, plus automatic bill splitting.
          </p>
          <div className="space-y-3">
            <div>
              <label className="text-xs text-slate-400 block mb-1">Your name (Host)</label>
              <input
                type="text"
                value={memberName}
                onChange={(e) => setMemberName(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-emerald-500"
              />
            </div>
            <div>
              <label className="text-xs text-slate-400 block mb-1">Choose open restaurant in {city}</label>
              <select
                value={selectedRestId}
                onChange={(e) => setSelectedRestId(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-emerald-500"
              >
                {openRestaurants.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} · {r.cuisine} (⭐ {r.rating})
                  </option>
                ))}
              </select>
            </div>
            <button
              onClick={handleCreateGroup}
              disabled={loading || !selectedRestId}
              className="w-full bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold py-3 rounded-xl text-sm transition-all flex items-center justify-center space-x-2"
            >
              {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              <span>Create Shareable Group Link</span>
            </button>
          </div>
        </div>

        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6 space-y-4 shadow-xl">
          <h2 className="text-lg font-bold text-slate-100">Join a Friend&apos;s Group Order</h2>
          <p className="text-sm text-slate-400">
            Paste a 6-character group code shared by a friend to add your dishes to the shared cart.
          </p>
          <div className="flex space-x-2">
            <input
              type="text"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="e.g. A1B2C3"
              className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-sm font-mono uppercase text-emerald-400 focus:outline-none focus:border-emerald-500"
            />
            <button
              onClick={() => loadGroup(joinCode)}
              disabled={loading || !joinCode.trim()}
              className="bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-100 border border-slate-700 px-5 py-2.5 rounded-xl font-semibold text-sm"
            >
              Join
            </button>
          </div>
        </div>
      </div>
    );
  }

  const { group, subtotal, deliveryFee, total, split } = groupSummary;

  return (
    <div className="space-y-6">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <div className="flex items-center space-x-3">
            <span className="font-mono text-lg font-bold text-emerald-400">#{group.code}</span>
            <span className={`text-xs px-2.5 py-0.5 rounded-full font-semibold ${group.status === 'OPEN' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' : 'bg-amber-500/10 text-amber-400 border border-amber-500/20'}`}>
              {group.status}
            </span>
          </div>
          <h2 className="text-xl font-bold text-slate-100 mt-1">{group.restaurantName}</h2>
          <p className="text-xs text-slate-400">Hosted by {group.hostName} · {group.city} · {group.items.length} items</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={copyShareLink}
            className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold px-4 py-2.5 rounded-xl text-sm flex items-center space-x-2"
          >
            <Copy className="w-4 h-4" />
            <span>Copy Share Link</span>
          </button>
          {group.status === 'OPEN' && group.hostToken === token && (
            <button
              onClick={handleLockGroup}
              className="bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/30 font-semibold px-4 py-2.5 rounded-xl text-sm flex items-center space-x-2"
            >
              <Lock className="w-4 h-4" />
              <span>Lock & Finalize</span>
            </button>
          )}
          <button
            onClick={() => {
              setGroupSummary(null);
              setMenuDishes([]);
            }}
            className="bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 px-3 py-2.5 rounded-xl text-sm"
          >
            Leave
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Menu + Per-Member Safety Filter */}
        <div className="lg:col-span-2 space-y-4">
          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 space-y-3">
            <div className="flex items-center space-x-2 text-xs font-semibold text-emerald-400 uppercase tracking-wider">
              <ShieldCheck className="w-4 h-4" />
              <span>Your Member Guardrails (applied when you add items)</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <input
                type="text"
                value={memberName}
                onChange={(e) => setMemberName(e.target.value)}
                placeholder="Your name"
                className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-100"
              />
              <select
                value={memberDiet}
                onChange={(e) => setMemberDiet(e.target.value as any)}
                className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-100"
              >
                <option value="veg">Vegetarian</option>
                <option value="jain">Jain-friendly</option>
                <option value="eggetarian">Eggetarian</option>
                <option value="nonveg">Non-veg</option>
              </select>
              <input
                type="text"
                value={memberAllergens}
                onChange={(e) => setMemberAllergens(e.target.value)}
                placeholder="Allergens (e.g. peanuts, dairy)"
                className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-h-[520px] overflow-y-auto pr-1">
            {menuDishes.map((dish) => (
              <div key={dish.id} className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 flex flex-col justify-between">
                <div>
                  <div className="flex justify-between items-center mb-1.5">
                    <span className={`text-[11px] px-2 py-0.5 rounded font-medium ${
                      dish.vegType === 'egg'
                        ? 'bg-amber-500/10 text-amber-400'
                        : dish.isVeg
                        ? 'bg-emerald-500/10 text-emerald-400'
                        : 'bg-rose-500/10 text-rose-400'
                    }`}>
                      {dish.vegType === 'egg' ? 'EGG' : dish.isVeg ? 'VEG' : 'NON-VEG'} {dish.isJain ? '· Jain' : ''}
                    </span>
                    <span className="font-bold text-emerald-400">₹{dish.price}</span>
                  </div>
                  <h4 className="font-semibold text-sm text-slate-100">{dish.name}</h4>
                  {dish.allergens?.length > 0 && (
                    <p className="text-[11px] text-amber-400 mt-1">Allergens: {dish.allergens.join(', ')}</p>
                  )}
                </div>
                <button
                  onClick={() => handleAddDish(dish.id)}
                  disabled={group.status !== 'OPEN'}
                  className="mt-3 w-full bg-slate-800 hover:bg-emerald-500 hover:text-slate-950 disabled:opacity-50 border border-slate-700 hover:border-emerald-500 text-slate-200 py-2 rounded-xl text-xs font-semibold transition-all flex items-center justify-center space-x-1.5"
                >
                  <UtensilsCrossed className="w-3.5 h-3.5" />
                  <span>Add for {memberName.trim() || 'Friend'}</span>
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Live Shared Cart + Bill Split */}
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6 space-y-4 h-fit shadow-xl">
          <h3 className="font-bold text-slate-100 flex items-center justify-between">
            <span>Shared Cart & Split</span>
            <span className="text-emerald-400 font-mono text-sm">₹{total}</span>
          </h3>

          {group.items.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">No items yet. Add dishes or share the link with friends!</p>
          ) : (
            <>
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {group.items.map((item: any) => (
                  <div key={item.id} className="bg-slate-950/60 border border-slate-800 rounded-xl p-3 flex justify-between items-start text-xs">
                    <div className="pr-2">
                      <span className="text-emerald-400 font-semibold">{item.memberName}</span>
                      <div className="text-slate-200 font-medium mt-0.5">{item.dish.name} ×{item.quantity}</div>
                    </div>
                    <span className="text-slate-200 font-bold">₹{item.dish.price * item.quantity}</span>
                  </div>
                ))}
              </div>

              <div className="pt-3 border-t border-slate-800 space-y-1.5 text-xs">
                <div className="flex justify-between text-slate-400">
                  <span>Subtotal</span>
                  <span>₹{subtotal}</span>
                </div>
                <div className="flex justify-between text-slate-400">
                  <span>Delivery Fee (split evenly)</span>
                  <span>₹{deliveryFee}</span>
                </div>
                <div className="flex justify-between text-sm font-bold text-emerald-400 pt-1">
                  <span>Group Total</span>
                  <span>₹{total}</span>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-800 space-y-2">
                <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Per-Person Split</span>
                {split.map((s: any) => (
                  <div key={s.memberName} className="flex justify-between items-center text-xs bg-slate-950/50 px-3 py-2 rounded-lg border border-slate-800/80">
                    <span className="text-slate-200 font-medium">{s.memberName}</span>
                    <span className="text-emerald-400 font-bold">₹{s.totalDue}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
