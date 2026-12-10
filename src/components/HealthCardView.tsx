import React, { useEffect, useState } from 'react';
import { IdCard, Phone, Save, ShieldAlert, Check } from 'lucide-react';
import type { UIStrings } from '../data/languages';
import { getKV, setKV, type EmergencyHealthCard } from '../lib/db';

interface HealthCardViewProps {
  t: UIStrings;
}

const DEFAULT_CARD: EmergencyHealthCard = {
  id: 'primary-emergency-card',
  fullName: '',
  dateOfBirth: '',
  bloodType: 'O+',
  conditions: '',
  allergies: '',
  medications: '',
  emergencyContactName: '',
  emergencyContactPhone: '',
  notes: '',
  updatedAt: Date.now(),
};

export const HealthCardView: React.FC<HealthCardViewProps> = ({ t }) => {
  const [card, setCard] = useState<EmergencyHealthCard>(DEFAULT_CARD);
  const [savedToast, setSavedToast] = useState(false);

  useEffect(() => {
    getKV<EmergencyHealthCard>('emergency-card').then((stored) => {
      if (stored) setCard(stored);
    });
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const updated = { ...card, updatedAt: Date.now() };
    await setKV('emergency-card', updated);
    setCard(updated);
    setSavedToast(true);
    window.setTimeout(() => setSavedToast(false), 3000);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Live Emergency Display Card (High Contrast for Paramedics) */}
      <div className="lg:col-span-5 rounded-3xl bg-gradient-to-br from-violet-800 via-violet-700 to-purple-800 text-white p-6 shadow-md space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <IdCard className="w-6 h-6 text-sky-300" />
            <h2 className="text-lg font-bold">{t.offlineEmergencyCard}</h2>
          </div>
          <span className="font-mono tabular-nums text-lg font-extrabold bg-white/15 px-3 py-1 rounded-xl">
            {card.bloodType || '—'}
          </span>
        </div>

        <div className="space-y-3 text-sm">
          <div>
            <p className="text-xs text-violet-200">Patient Name</p>
            <p className="text-base font-bold">{card.fullName || 'Not set'}</p>
          </div>

          <div className="rounded-2xl bg-rose-500/25 border border-rose-300/30 p-3">
            <div className="flex items-center gap-1.5 text-xs font-bold text-rose-100">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>Drug Allergies</span>
            </div>
            <p className="text-sm font-semibold mt-1">
              {card.allergies || 'None recorded'}
            </p>
          </div>

          <div>
            <p className="text-xs text-violet-200">Chronic Conditions</p>
            <p className="font-medium">{card.conditions || 'None recorded'}</p>
          </div>

          <div>
            <p className="text-xs text-violet-200">Current Medications</p>
            <p className="font-medium">{card.medications || 'None recorded'}</p>
          </div>

          <div className="pt-2 border-t border-white/15 flex items-center justify-between gap-2">
            <div>
              <p className="text-xs text-violet-200">Emergency Contact</p>
              <p className="font-bold">
                {card.emergencyContactName || '—'}
              </p>
              <p className="font-mono tabular-nums text-sky-200">
                {card.emergencyContactPhone || ''}
              </p>
            </div>
            {card.emergencyContactPhone && (
              <a
                href={`tel:${card.emergencyContactPhone}`}
                className="min-h-[44px] px-4 rounded-xl bg-white text-violet-900 text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
              >
                <Phone className="w-4 h-4" />
                <span>Call</span>
              </a>
            )}
          </div>
        </div>
      </div>

      {/* Edit Form (Stored Offline in IndexedDB) */}
      <form
        onSubmit={handleSave}
        className="lg:col-span-7 rounded-3xl bg-white border border-violet-100 shadow-sm p-5 sm:p-6 space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Full Name
            </label>
            <input
              type="text"
              value={card.fullName}
              onChange={(e) => setCard({ ...card, fullName: e.target.value })}
              placeholder="Patient full name"
              className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3.5 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Blood Type
              </label>
              <select
                value={card.bloodType}
                onChange={(e) => setCard({ ...card, bloodType: e.target.value })}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm font-mono"
              >
                {['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'].map((bt) => (
                  <option key={bt} value={bt}>
                    {bt}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Birth Year / DOB
              </label>
              <input
                type="text"
                value={card.dateOfBirth}
                onChange={(e) => setCard({ ...card, dateOfBirth: e.target.value })}
                placeholder="YYYY-MM-DD"
                className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm font-mono"
              />
            </div>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">
            Drug & Food Allergies
          </label>
          <input
            type="text"
            value={card.allergies}
            onChange={(e) => setCard({ ...card, allergies: e.target.value })}
            placeholder="e.g. Penicillin, Sulfa, Peanuts"
            className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3.5 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">
            Chronic Conditions
          </label>
          <input
            type="text"
            value={card.conditions}
            onChange={(e) => setCard({ ...card, conditions: e.target.value })}
            placeholder="e.g. Type 2 Diabetes, Hypertension, Asthma"
            className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3.5 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">
            Current Daily Medications
          </label>
          <textarea
            rows={2}
            value={card.medications}
            onChange={(e) => setCard({ ...card, medications: e.target.value })}
            placeholder="e.g. Metformin 500mg BID, Lisinopril 10mg"
            className="w-full rounded-xl border border-slate-200 p-3 text-sm"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Emergency Contact Name
            </label>
            <input
              type="text"
              value={card.emergencyContactName}
              onChange={(e) =>
                setCard({ ...card, emergencyContactName: e.target.value })
              }
              placeholder="Relative or caregiver"
              className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Emergency Contact Phone
            </label>
            <input
              type="tel"
              value={card.emergencyContactPhone}
              onChange={(e) =>
                setCard({ ...card, emergencyContactPhone: e.target.value })
              }
              placeholder="+964 / +1 ..."
              className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3.5 text-sm font-mono"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <button
            type="submit"
            className="min-h-[48px] px-6 rounded-2xl bg-violet-700 text-white text-sm font-semibold hover:bg-violet-800 inline-flex items-center gap-2 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>{t.saveCardBtn}</span>
          </button>

          {savedToast && (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
              <Check className="w-4 h-4" />
              <span>{t.cardSavedMsg}</span>
            </span>
          )}
        </div>
      </form>
    </div>
  );
};
