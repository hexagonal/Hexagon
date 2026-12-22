import Tuples.Append.Instances
namespace AppendModel.Orders
open Visible Shape Authority Net Instances

theorem allEqs (ps : Equations) (s : Sub) :
    solves s ps ↔ ∀ e ∈ ps, act s e.1 = act s e.2 := by
  induction ps with
  | nil => simp [solves]
  | cons p ps ih =>
    cases p
    simp [solves,ih]

theorem reorder (pe : ps.Perm qs) (pj : js.Perm ks) :
    Net.solved ps js = Net.solved qs ks :=
  order (fun ρ => by simp only [allEqs,pe.mem_iff]) pj _ _

-- Even if two strategies choose different hole representatives, they
-- agree on every dependency on fixed slots in the final network.
def determined (ps : Equations) (js : List Job) (ts : Types) (t : Shape) :=
  ∀ s u, model ps js s → model ps js u → same ts s u → act s t = act u t

theorem criterion (p : Principal ps js σ) (ts : Types) (t : Shape) :
    Sharing.protectedBy σ ts t ↔ determined ps js ts t := by
  constructor
  · intro sub s u hs hu eq
    obtain ⟨v,keep,rfl⟩ := (one p hu ts s).mpr ⟨hs,eq⟩
    rw [comp,←show act u (act σ t) = act u t by
      rw [←comp,show act u ∘ σ = u from funext (p.2 u hu)]]
    exact (Sharing.agreeTerm ..).mpr fun i k => keep i (sub k)
  · intro det i hi
    let v : Sub := fun j => if j ∈ support (Sharing.normal σ ts) then hole j else atom 0
    have a : unchanged (Sharing.normal σ ts) v :=
      (environment ..).mpr (fun j hj => by simp [v,hj])
    have eq : same ts (act v ∘ σ) σ :=
      fun w hw => (comp v σ w).trans (a _ (List.mem_map.mpr ⟨_,hw,rfl⟩))
    have keep := det _ _ (post p.1 v) p.1 eq
    rw [comp,exactSupport] at keep
    have := keep i hi
    by_cases k : i ∈ support (Sharing.normal σ ts)
    · exact k
    · simp [v,k] at this

theorem fixedAcrossOrders (pe : ps.Perm qs) (pj : js.Perm ks)
    (p : Principal ps js σ) (q : Principal qs ks τ) (ts : Types) (t : Shape) :
    Sharing.protectedBy σ ts t ↔ Sharing.protectedBy τ ts t := by
  rw [criterion p,criterion q]
  simp only [determined,model,allEqs,pe.mem_iff,pj.mem_iff]
end AppendModel.Orders
