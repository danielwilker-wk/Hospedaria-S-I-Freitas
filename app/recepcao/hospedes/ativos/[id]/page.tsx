'use client'

import { useEffect, useState } from 'react'
import { useRouter, useParams } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { ArrowLeft, Plus, CheckCircle, CreditCard, Clock } from 'lucide-react'
import Link from 'next/link'

const PROPERTY_ID = '00000000-0000-0000-0000-000000000001'

const CHARGE_TYPES = [
  { value: 'bar',         label: 'Bar' },
  { value: 'restaurante', label: 'Restaurante' },
  { value: 'lavandaria',  label: 'Lavandaria' },
  { value: 'frigobar',    label: 'Frigobar' },
  { value: 'outro',       label: 'Outro' },
]

export default function FichaHospedePage() {
  const router = useRouter()
  const { id } = useParams<{ id: string }>()
  const [stay, setStay] = useState<any>(null)
  const [charges, setCharges] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [staffId, setStaffId] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [saving, setSaving] = useState(false)
  const [success, setSuccess] = useState(false)

  const [form, setForm] = useState({
    charge_type: 'bar',
    description: '',
    amount: '',
    paid_now: false,
    payment_method: 'numerario',
  })

  useEffect(() => {
    const supabase = createClient()
    async function load() {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) { router.push('/auth/login'); return }
      setStaffId(session.user.id)

      const { data: stayData } = await supabase
        .from('stays')
        .select(`
          *,
          rooms(number, room_types(name, individual_price, duplo_price)),
          guests(full_name, surname, nationality, document_number, phone)
        `)
        .eq('id', id)
        .single()

      const { data: chargesData } = await supabase
        .from('stay_charges')
        .select('*')
        .eq('stay_id', id)
        .order('created_at', { ascending: false })

      setStay(stayData)
      setCharges(chargesData ?? [])

      // Conta da empresa (para estadias a crédito): pagamentos já feitos pela empresa e consumos a crédito
      const [{ data: pays }, { data: rs }, { data: bs }] = await Promise.all([
        supabase.from('payments').select('amount, paid_by_company').eq('source_id', id),
        supabase.from('restaurant_sales').select('value, company_id').eq('stay_id', id),
        supabase.from('bar_sales').select('company_id, bar_sale_items(subtotal)').eq('stay_id', id),
      ])
      setEmpPago((pays ?? []).filter((p: any) => p.paid_by_company).reduce((s: number, p: any) => s + Number(p.amount), 0))
      setEmpConsumos(
        (rs ?? []).filter((r: any) => r.company_id).reduce((s: number, r: any) => s + Number(r.value), 0) +
        (bs ?? []).filter((b: any) => b.company_id).reduce((s: number, b: any) => s + (b.bar_sale_items ?? []).reduce((a: number, i: any) => a + Number(i.subtotal), 0), 0)
      )
      setLoading(false)
    }
    load()
  }, [id, router])

  const [empPago, setEmpPago] = useState(0)
  const [empConsumos, setEmpConsumos] = useState(0)
  const [showEmp, setShowEmp] = useState(false)
  const [empSaving, setEmpSaving] = useState(false)
  const [empErro, setEmpErro] = useState('')
  const [emp, setEmp] = useState({ amount: '', method: 'transferencia', bank: 'BIC' })

  const pendingTotal = charges.filter(c => !c.paid_now).reduce((sum, c) => sum + Number(c.amount), 0)
  const paidTotal = charges.filter(c => c.paid_now).reduce((sum, c) => sum + Number(c.amount), 0)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    const supabase = createClient()

    const { data, error } = await supabase
      .from('stay_charges')
      .insert({
        property_id: PROPERTY_ID,
        stay_id: id,
        charge_type: form.charge_type,
        description: form.description,
        amount: Number(form.amount),
        paid_now: form.paid_now,
        payment_method: form.paid_now ? form.payment_method : null,
        recorded_by: staffId,
      })
      .select()
      .single()

    if (!error && data) {
      setCharges(prev => [data, ...prev])
      if (!form.paid_now) {
        await supabase
          .from('stays')
          .update({ amount_due: (stay.amount_due ?? 0) + Number(form.amount) })
          .eq('id', id)
        setStay((prev: any) => ({ ...prev, amount_due: (prev.amount_due ?? 0) + Number(form.amount) }))
      }
      setSuccess(true)
      setForm({ charge_type: 'bar', description: '', amount: '', paid_now: false, payment_method: 'numerario' })
      setShowForm(false)
      setTimeout(() => setSuccess(false), 3000)
    }
    setSaving(false)
  }

  // ---- Diferença de quarto (individual → duplo) ----
  const [showDif, setShowDif] = useState(false)
  const [difSaving, setDifSaving] = useState(false)
  const [difErro, setDifErro] = useState('')
  const [dif, setDif] = useState({ amount: '', noites: '1', paid_now: true, method: 'numerario', bank: 'BIC', set_duplo: true })

  const rt = stay?.rooms?.room_types
  const diffNoite = rt ? Math.max(0, Number(rt.duplo_price ?? 0) - Number(rt.individual_price ?? 0)) : 0

  function mudarNoites(n: string) {
    const v = Math.max(1, Number(n) || 1)
    setDif(p => ({ ...p, noites: String(v), amount: diffNoite > 0 ? String(diffNoite * v) : p.amount }))
  }

  async function registarDiferenca(e: React.FormEvent) {
    e.preventDefault()
    setDifErro('')
    const valor = Number(dif.amount)
    if (!valor || valor <= 0) { setDifErro('Indique o valor da diferença.'); return }
    const forma = dif.paid_now
      ? `PAGO AGORA em ${dif.method === 'numerario' ? 'numerário' : dif.method === 'tpa' ? `TPA ${dif.bank}` : `transferência ${dif.bank}`}`
      : 'a pagar no check-out'
    if (!window.confirm(`Quarto ${stay.rooms?.number}: registar diferença de ${valor.toLocaleString('pt-AO')} Kz (${forma})${dif.set_duplo ? ' e passar a ocupação para duplo' : ''}?`)) return
    setDifSaving(true)
    const supabase = createClient()
    const { error } = await supabase.rpc('registar_diferenca_quarto', {
      p_stay_id: id,
      p_amount: valor,
      p_paid_now: dif.paid_now,
      p_method: dif.paid_now ? dif.method : null,
      p_bank: dif.paid_now && dif.method !== 'numerario' ? dif.bank : null,
      p_set_duplo: dif.set_duplo,
      p_descricao: `Diferença de quarto (individual → duplo) · ${dif.noites} noite(s)`,
    })
    setDifSaving(false)
    if (error) { setDifErro(error.message); return }
    window.location.reload()
  }

  // ---- Conta da empresa: total acumulado até agora e pagamentos adiantados ----
  const diaDe = (t: Date) => { const x = new Date(t.getTime() - 12 * 60 * 60 * 1000); return new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime() }
  const diariasAteAgora = stay
    ? Math.max(1, Math.round((diaDe(stay.check_out_at ? new Date(stay.check_out_at) : new Date()) - diaDe(new Date(stay.check_in_at))) / 86400000) + 1)
    : 1
  const empHospedagem = stay ? diariasAteAgora * Number(stay.room_value ?? 0) : 0
  const empOutros = charges.filter(c => !c.paid_now && c.company_id).reduce((s, c) => s + Number(c.amount), 0)
  const empTotal = empHospedagem + empConsumos + empOutros
  const empEmAberto = Math.max(0, empTotal - empPago)

  async function registarPagamentoParcialEmpresa(e: React.FormEvent) {
    e.preventDefault()
    setEmpErro('')
    const valor = Number(emp.amount)
    if (!valor || valor <= 0) { setEmpErro('Indique o valor.'); return }
    const forma = emp.method === 'numerario' ? 'numerário' : emp.method === 'tpa' ? `TPA ${emp.bank}` : `transferência ${emp.bank}`
    if (!window.confirm(`A empresa pagou ${valor.toLocaleString('pt-AO')} Kz por ${forma} (pagamento parcial da conta do quarto ${stay.rooms?.number}). Confirmar?`)) return
    setEmpSaving(true)
    const supabase = createClient()
    const { error } = await supabase.rpc('registar_adiantamento_empresa', {
      p_stay_id: id, p_amount: valor, p_method: emp.method,
      p_bank: emp.method === 'numerario' ? null : emp.bank,
    })
    setEmpSaving(false)
    if (error) { setEmpErro(error.message); return }
    window.location.reload()
  }

  if (loading) return (
    <div className="flex items-center justify-center h-64">
      <p className="text-ink-muted text-sm">A carregar...</p>
    </div>
  )
  if (!stay) return <div className="text-center py-12 text-ink-muted">Estadia não encontrada.</div>

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="flex items-center gap-3">
        <Link href="/recepcao/hospedes/ativos" className="btn-ghost p-2">
          <ArrowLeft size={16}/>
        </Link>
        <div>
          <h1 className="text-xl font-semibold text-ink">
            {stay.guests?.full_name} {stay.guests?.surname}
          </h1>
          <p className="text-sm text-ink-muted">
            Quarto {stay.rooms?.number} · {stay.rooms?.room_types?.name} · {stay.occupancy}
          </p>
        </div>
      </div>

      {success && (
        <div className="card border-green-300 bg-green-50 flex items-center gap-3 text-green-700">
          <CheckCircle size={16}/>
          <span className="font-medium text-sm">Consumo registado!</span>
        </div>
      )}

      {/* Resumo financeiro */}
      <div className="grid grid-cols-3 gap-4">
        <div className="card text-center">
          <p className="text-xs text-ink-muted mb-1">Alojamento</p>
          <p className="font-bold text-ink">{Number(stay.room_value).toLocaleString('pt-AO')} Kz</p>
        </div>
        <div className="card text-center">
          <p className="text-xs text-ink-muted mb-1">Pagos durante estadia</p>
          <p className="font-bold text-green-600">{paidTotal.toLocaleString('pt-AO')} Kz</p>
        </div>
        <div className="card text-center border-brand-200">
          <p className="text-xs text-ink-muted mb-1">Total no check-out</p>
          <p className="font-bold text-brand-500">
            {(Number(stay.amount_due) + pendingTotal).toLocaleString('pt-AO')} Kz
          </p>
        </div>
      </div>

      {/* Conta da empresa (estadias a crédito) */}
      {stay.billed_to === 'empresa' && stay.status === 'ativo' && (
        <div className="card space-y-3 border-brand-200">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-ink">Conta da empresa</h2>
              <p className="text-xs text-ink-muted">Pagamentos parciais da empresa por conta das diárias já consumidas, enquanto o hóspede continua (ex.: pelo menos 50% do total).</p>
            </div>
            {!showEmp && (
              <button onClick={() => { setShowEmp(true); setEmp(p => ({ ...p, amount: empEmAberto > 0 ? String(Math.round(empEmAberto / 2)) : '' })) }}
                className="btn-secondary text-sm">Registar pagamento da empresa</button>
            )}
          </div>
          <div className="grid grid-cols-3 gap-3 text-center">
            <div><p className="text-xs text-ink-muted">Total até agora</p><p className="font-bold text-ink">{empTotal.toLocaleString('pt-AO')} Kz</p></div>
            <div><p className="text-xs text-ink-muted">Já pago pela empresa</p><p className="font-bold text-green-600">{empPago.toLocaleString('pt-AO')} Kz</p></div>
            <div><p className="text-xs text-ink-muted">Em aberto</p><p className="font-bold text-brand-500">{empEmAberto.toLocaleString('pt-AO')} Kz</p></div>
          </div>
          <p className="text-xs text-ink-muted">
            {diariasAteAgora} diária(s) × {Number(stay.room_value).toLocaleString('pt-AO')} Kz
            {empConsumos + empOutros > 0 ? ` + consumos ${(empConsumos + empOutros).toLocaleString('pt-AO')} Kz` : ''}. Valor estimado; o total final fecha no check-out.
          </p>
          {showEmp && (
            <form onSubmit={registarPagamentoParcialEmpresa} className="space-y-3">
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="label">Valor pago (Kz)</label>
                  <input type="number" min="0" required className="input" value={emp.amount} onChange={e => setEmp(p => ({ ...p, amount: e.target.value }))} />
                </div>
                <div>
                  <label className="label">Método</label>
                  <select className="input" value={emp.method} onChange={e => setEmp(p => ({ ...p, method: e.target.value }))}>
                    <option value="transferencia">Transferência</option>
                    <option value="tpa">TPA</option>
                    <option value="numerario">Numerário</option>
                  </select>
                </div>
                {emp.method !== 'numerario' && (
                  <div>
                    <label className="label">Banco</label>
                    <select className="input" value={emp.bank} onChange={e => setEmp(p => ({ ...p, bank: e.target.value }))}>
                      {['BIC', 'BAI', 'BFA', 'BCI', 'BNI', 'ATLANTICO'].map(b => <option key={b} value={b}>{b}</option>)}
                    </select>
                  </div>
                )}
              </div>
              {empErro && <p className="text-sm text-red-600">{empErro}</p>}
              <div className="flex gap-2">
                <button type="submit" disabled={empSaving} className="btn-primary flex-1">{empSaving ? 'A guardar...' : 'Guardar pagamento'}</button>
                <button type="button" onClick={() => setShowEmp(false)} className="btn-secondary flex-1">Cancelar</button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Diferença de quarto */}
      <div className="card space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-ink">Diferença de quarto</h2>
            <p className="text-xs text-ink-muted">
              Hóspede entrou como individual e passou a duplo (visitas)?
              {diffNoite > 0 && ` Diferença por noite: ${diffNoite.toLocaleString('pt-AO')} Kz.`}
            </p>
          </div>
          {!showDif && (
            <button onClick={() => { setShowDif(true); setDif(p => ({ ...p, amount: diffNoite > 0 ? String(diffNoite) : '' })) }}
              className="btn-secondary text-sm">Registar diferença</button>
          )}
        </div>
        {showDif && (
          <form onSubmit={registarDiferenca} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">Noites a cobrar</label>
                <input type="number" min="1" className="input" value={dif.noites} onChange={e => mudarNoites(e.target.value)} />
              </div>
              <div>
                <label className="label">Valor da diferença (Kz)</label>
                <input type="number" min="0" required className="input" value={dif.amount}
                  onChange={e => setDif(p => ({ ...p, amount: e.target.value }))} />
              </div>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => setDif(p => ({ ...p, paid_now: true }))}
                className={`flex-1 py-2 rounded-lg text-sm font-medium ${dif.paid_now ? 'bg-green-500 text-white' : 'bg-surface-muted text-ink-muted'}`}>
                Pago agora
              </button>
              <button type="button" onClick={() => setDif(p => ({ ...p, paid_now: false }))}
                className={`flex-1 py-2 rounded-lg text-sm font-medium ${!dif.paid_now ? 'bg-brand-500 text-white' : 'bg-surface-muted text-ink-muted'}`}>
                Pagar no check-out
              </button>
            </div>
            {dif.paid_now && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label">Método</label>
                  <select className="input" value={dif.method} onChange={e => setDif(p => ({ ...p, method: e.target.value }))}>
                    <option value="numerario">Numerário</option>
                    <option value="tpa">TPA</option>
                    <option value="transferencia">Transferência</option>
                  </select>
                </div>
                {dif.method !== 'numerario' && (
                  <div>
                    <label className="label">Banco</label>
                    <select className="input" value={dif.bank} onChange={e => setDif(p => ({ ...p, bank: e.target.value }))}>
                      {['BIC', 'BAI', 'BFA', 'BCI', 'BNI', 'ATLANTICO'].map(b => <option key={b} value={b}>{b}</option>)}
                    </select>
                  </div>
                )}
              </div>
            )}
            {stay.occupancy === 'individual' && (
              <label className="flex items-center gap-2 text-sm text-ink">
                <input type="checkbox" checked={dif.set_duplo} onChange={e => setDif(p => ({ ...p, set_duplo: e.target.checked }))} />
                Passar a ocupação do quarto para duplo
              </label>
            )}
            {difErro && <p className="text-sm text-red-600">{difErro}</p>}
            <div className="flex gap-2">
              <button type="submit" disabled={difSaving} className="btn-primary flex-1">{difSaving ? 'A guardar...' : 'Guardar diferença'}</button>
              <button type="button" onClick={() => setShowDif(false)} className="btn-secondary flex-1">Cancelar</button>
            </div>
          </form>
        )}
      </div>

      {/* Dados do hóspede */}
      <div className="card space-y-2">
        <h2 className="text-xs font-bold text-ink-muted uppercase tracking-wide">Dados do Hóspede</h2>
        <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
          <div className="flex justify-between">
            <span className="text-ink-muted">Documento</span>
            <span>{stay.guests?.document_number || '—'}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-ink-muted">Nacionalidade</span>
            <span>{stay.guests?.nationality || '—'}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-ink-muted">Telemóvel</span>
            <span>{stay.guests?.phone || '—'}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-ink-muted">Check-in</span>
            <span>{new Date(stay.check_in_at).toLocaleDateString('pt-AO')}</span>
          </div>
          {stay.check_out_planned_at && (
            <div className="flex justify-between">
              <span className="text-ink-muted">Check-out previsto</span>
              <span>{new Date(stay.check_out_planned_at).toLocaleDateString('pt-AO')}</span>
            </div>
          )}
        </div>
      </div>

      {/* Consumos */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-ink">Consumos durante a estadia</h2>
          <button onClick={() => setShowForm(true)} className="btn-primary flex items-center gap-1.5 text-sm">
            <Plus size={14}/> Adicionar
          </button>
        </div>

        {showForm && (
          <div className="card border-brand-200 space-y-4">
            <h3 className="text-sm font-semibold text-ink">Novo consumo</h3>
            <form onSubmit={handleSubmit} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label">Tipo</label>
                  <select className="input" value={form.charge_type}
                    onChange={e => setForm(p => ({ ...p, charge_type: e.target.value }))}>
                    {CHARGE_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </select>
                </div>
                <div>
                  <label className="label">Valor (Kz)</label>
                  <input type="number" required min="0" className="input" placeholder="0"
                    value={form.amount} onChange={e => setForm(p => ({ ...p, amount: e.target.value }))}/>
                </div>
              </div>
              <div>
                <label className="label">Descrição</label>
                <input type="text" required className="input" placeholder="Ex: 2 cervejas, 1 refeição..."
                  value={form.description} onChange={e => setForm(p => ({ ...p, description: e.target.value }))}/>
              </div>
              <div>
                <label className="label">Pagamento</label>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setForm(p => ({ ...p, paid_now: false }))}
                    className={`flex-1 py-2 rounded-lg text-sm font-medium flex items-center justify-center gap-1.5 
                      ${!form.paid_now ? 'bg-brand-500 text-white' : 'bg-surface-muted text-ink-muted'}`}>
                    <Clock size={13}/> Debitar no check-out
                  </button>
                  <button type="button" onClick={() => setForm(p => ({ ...p, paid_now: true }))}
                    className={`flex-1 py-2 rounded-lg text-sm font-medium flex items-center justify-center gap-1.5
                      ${form.paid_now ? 'bg-green-500 text-white' : 'bg-surface-muted text-ink-muted'}`}>
                    <CreditCard size={13}/> Pago agora
                  </button>
                </div>
              </div>
              {form.paid_now && (
                <div>
                  <label className="label">Método de pagamento</label>
                  <select className="input" value={form.payment_method}
                    onChange={e => setForm(p => ({ ...p, payment_method: e.target.value }))}>
                    <option value="numerario">Numerário</option>
                    <option value="tpa">TPA</option>
                    <option value="transferencia">Transferência</option>
                  </select>
                </div>
              )}
              <div className="flex gap-2">
                <button type="submit" disabled={saving} className="btn-primary flex-1">
                  {saving ? 'A guardar...' : 'Guardar'}
                </button>
                <button type="button" onClick={() => setShowForm(false)} className="btn-secondary flex-1">
                  Cancelar
                </button>
              </div>
            </form>
          </div>
        )}

        {charges.length === 0 ? (
          <div className="card text-center py-8 text-ink-muted text-sm">
            Sem consumos registados.
          </div>
        ) : (
          <div className="card overflow-hidden p-0">
            <table className="w-full text-sm">
              <thead className="bg-surface-muted border-b border-surface-border">
                <tr>
                  <th className="text-left px-4 py-3 text-xs font-bold text-ink-muted uppercase">Tipo</th>
                  <th className="text-left px-4 py-3 text-xs font-bold text-ink-muted uppercase">Descrição</th>
                  <th className="text-right px-4 py-3 text-xs font-bold text-ink-muted uppercase">Valor</th>
                  <th className="text-center px-4 py-3 text-xs font-bold text-ink-muted uppercase">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-border">
                {charges.map(c => (
                  <tr key={c.id} className="hover:bg-surface-muted">
                    <td className="px-4 py-3 font-medium capitalize">{c.charge_type}</td>
                    <td className="px-4 py-3 text-ink-muted">{c.description}</td>
                    <td className="px-4 py-3 text-right font-semibold">
                      {Number(c.amount).toLocaleString('pt-AO')} Kz
                    </td>
                    <td className="px-4 py-3 text-center">
                      {c.paid_now
                        ? <span className="badge-enviado">Pago</span>
                        : <span className="badge-rascunho">No check-out</span>
                      }
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <Link
          href={`/recepcao/checkout/${id}`}
          className="btn-primary w-full py-3 flex items-center justify-center gap-2"
        >
          Avançar para Check-out
        </Link>
      </div>
    </div>
  )
}
