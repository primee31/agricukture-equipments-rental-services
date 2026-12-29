import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { Sprout, Clock, Tractor, MapPin, Phone, CloudRain, ArrowLeft, CheckCircle2 } from 'lucide-react';
import { apiFetch, fmtDateTime, inr } from '../lib/api';
import { Card, Badge } from '../components/UI';

export default function TrackPage() {
  const { token } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch(`/api/track/${encodeURIComponent(token)}`)
      .then(setData)
      .catch((err) => setError(err.message));
  }, [token]);

  return (
    <div className="min-h-screen bg-canvas py-8 px-4">
      <div className="max-w-lg mx-auto space-y-5">
        <div className="flex items-center justify-between">
          <Link to="/" className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-700 hover:underline">
            <ArrowLeft className="w-3.5 h-3.5" /> Dharti Agri Rentals
          </Link>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
            <Sprout className="w-4 h-4 text-brand-700" /> लाइव कतार लिंक
          </span>
        </div>

        {error && (
          <Card className="p-8 text-center">
            <p className="text-sm font-semibold text-red-700">{error}</p>
            <p className="text-xs text-slate-500 mt-1">Please check your WhatsApp booking code (e.g. TK-2005 or DH-2005).</p>
          </Card>
        )}

        {data?.booking && (
          <>
            <Card className="p-6 bg-brand-800 text-white border-0">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs text-brand-200 uppercase tracking-wider font-semibold">Live Queue Position</p>
                  <p className="text-4xl font-extrabold mt-1 tabular-nums">#{data.queue_position}</p>
                  <p className="text-xs text-brand-100 mt-1">
                    {data.jobs_ahead === 0
                      ? 'You are next in line! (आपकी बारी अगली है)'
                      : `${data.jobs_ahead} job(s) ahead of you in the fair FIFO queue`}
                  </p>
                </div>
                <Badge status={data.booking.status} className="bg-white/15 text-white ring-white/25" />
              </div>

              <div className="mt-5 pt-4 border-t border-white/15 grid grid-cols-2 gap-3 text-xs">
                <div>
                  <p className="text-brand-200">Booking Code</p>
                  <p className="font-bold text-sm">{data.booking.booking_code}</p>
                </div>
                <div>
                  <p className="text-brand-200">Service</p>
                  <p className="font-bold text-sm">{data.booking.service_label_hi || data.booking.service_label}</p>
                </div>
              </div>
            </Card>

            {data.booking.rain_flagged === 1 && (
              <div className="flex items-center gap-2.5 bg-amber-50 border border-amber-200 rounded-2xl p-4 text-xs text-amber-900">
                <CloudRain className="w-5 h-5 text-harvest-600 shrink-0" />
                <div>
                  <p className="font-bold">Weather Advisory (बारिश की चेतावनी)</p>
                  <p>Heavy rain forecast in {data.booking.village_name}. Our manager will send an updated WhatsApp slot if rescheduled.</p>
                </div>
              </div>
            )}

            <Card className="p-5 space-y-3">
              <h2 className="text-sm font-bold text-slate-900">Field & Machine Details</h2>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="flex items-start gap-2">
                  <MapPin className="w-4 h-4 text-brand-700 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-slate-500">Village & Field</p>
                    <p className="font-semibold text-slate-900">{data.booking.village_name} ({data.booking.village_name_hi})</p>
                    <p className="text-slate-600">{data.booking.field_name || 'Saved field'} · {data.booking.area_acres || data.booking.estimated_units} acres</p>
                  </div>
                </div>
                <div className="flex items-start gap-2">
                  <Tractor className="w-4 h-4 text-brand-700 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-slate-500">Assigned Machine</p>
                    <p className="font-semibold text-slate-900">{data.booking.machine_code || 'Allocating'}</p>
                    <p className="text-slate-600">{data.booking.machine_name || 'In dispatch queue'}</p>
                  </div>
                </div>
                <div className="flex items-start gap-2">
                  <Clock className="w-4 h-4 text-brand-700 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-slate-500">Scheduled ETA</p>
                    <p className="font-semibold text-slate-900">
                      {data.booking.scheduled_start ? fmtDateTime(data.booking.scheduled_start) : data.booking.requested_date}
                    </p>
                    <p className="text-slate-600">Includes ~{data.booking.travel_buffer_mins} min travel</p>
                  </div>
                </div>
                <div className="flex items-start gap-2">
                  <Phone className="w-4 h-4 text-brand-700 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-slate-500">Operator</p>
                    <p className="font-semibold text-slate-900">{data.booking.operator_name || 'Pending assignment'}</p>
                    {data.booking.operator_phone && <p className="text-slate-600">{data.booking.operator_phone}</p>}
                  </div>
                </div>
              </div>
              <div className="pt-3 border-t border-borderline flex items-center justify-between text-xs">
                <span className="text-slate-500">Estimated Bill (0% GST Exempt)</span>
                <span className="text-base font-bold text-brand-800 tabular-nums">{inr(data.booking.estimated_amount)}</span>
              </div>
            </Card>

            {data.booking.confirmation_hindi && (
              <Card className="p-5 bg-emerald-50/60 border-emerald-200">
                <p className="text-xs font-bold text-emerald-900 flex items-center gap-1.5 mb-2">
                  <CheckCircle2 className="w-4 h-4" /> WhatsApp / SMS Confirmation (हिंदी)
                </p>
                <pre className="whitespace-pre-wrap font-sans text-xs text-emerald-950 leading-relaxed">
                  {data.booking.confirmation_hindi}
                </pre>
              </Card>
            )}

            {data.updates?.length > 0 && (
              <Card className="p-5 space-y-2.5">
                <h2 className="text-sm font-bold text-slate-900">Recent Updates</h2>
                {data.updates.map((u, i) => (
                  <div key={i} className="text-xs bg-canvas rounded-xl p-3 space-y-1">
                    <div className="flex items-center justify-between text-slate-500">
                      <span className="uppercase font-semibold">{u.channel}</span>
                      <span>{fmtDateTime(u.created_at)}</span>
                    </div>
                    <p className="whitespace-pre-wrap text-slate-800">{u.message}</p>
                  </div>
                ))}
              </Card>
            )}
          </>
        )}
      </div>
    </div>
  );
}
