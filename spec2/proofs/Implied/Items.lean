import Foundations.Unifier
namespace ConstraintStudy
namespace Link
open Visible Shape

-- All shapes are ordinary terms. Each link stands for Item(owner) = result.
abbrev Links := List (Shape × Shape)
inductive Out where
  | found (t : Shape)
  | wait (s : Shape)
  | missing
  deriving DecidableEq, Repr
open Out
def later (f : Shape → Out) (ρ : Sub) : Out → Out
  | found t => found (act ρ t)
  | wait s => f (act ρ s)
  | missing => missing

-- f includes all currently available forward reductions and may
-- replace a delegated owner by a smaller one. Evidence is checked separately.
structure Family where
  f : Shape → Out
  law : ∀ ρ s, f (act ρ s) = later f ρ (f s)

def links (d : Family) (ρ : Sub) (ls : Links) :=
  ∀ g ∈ ls, d.f (act ρ g.1) = found (act ρ g.2)
def model (d : Family) (ρ : Sub) (ps : Equations) (ls : Links) :=
  solves ρ ps ∧ links d ρ ls

-- Normalise every still-live link under one MGU. Combine equations
-- from known reductions and merge links on the same normalized owner.
structure Pass where
  eqs : Equations
  rest : Links
  deriving Repr

def insert (s t : Shape) (q : Pass) : Pass :=
  match q.rest.lookup s with
  | some u => ⟨(t,u)::q.eqs,q.rest⟩
  | none => ⟨q.eqs,(s,t)::q.rest⟩

def pass (d : Family) (σ : Sub) : Links → Option Pass
  | [] => some ⟨[],[]⟩
  | (s,t)::ls => do
    let q ← pass d σ ls
    match d.f (act σ s) with
    | missing => none
    | found u => some ⟨(t,u)::q.eqs,q.rest⟩
    | wait owner => some (insert owner t q)

theorem fact {s u : Shape} (q : Links) (h : q.lookup s = some u) : (s,u) ∈ q := by
  induction q with
  | nil => contradiction
  | cons a q ih =>
    rcases a with ⟨x,y⟩
    by_cases e : s = x
    · subst x; simp [List.lookup] at h; simp [h]
    · exact List.mem_cons_of_mem _ (ih (by simpa [List.lookup,show (s == x) = false from beq_eq_false_iff_ne.mpr e] using h))

theorem insertExact (d : Family) (ρ : Sub) (s t : Shape) (q : Pass) :
    model d ρ (insert s t q).eqs (insert s t q).rest ↔
    d.f (act ρ s) = found (act ρ t) ∧ model d ρ q.eqs q.rest := by
  unfold insert
  cases e : q.rest.lookup s with
  | none => simp [model,links]; grind
  | some u =>
    have k : links d ρ q.rest → d.f (act ρ s) = found (act ρ u) :=
      fun h => h _ (fact _ e)
    simp only [model,solves]; grind

def holds (d : Family) (ρ : Sub) : Option Pass → Prop
  | none => False
  | some q => model d ρ q.eqs q.rest

theorem passExact (d : Family) (ρ σ : Sub) (fix : act ρ ∘ σ = ρ) (ls : Links) :
    links d ρ ls ↔ holds d ρ (pass d σ ls) := by
  induction ls with
  | nil => simp [pass,links,holds,model,solves]
  | cons pair ls ih =>
    rcases pair with ⟨s,t⟩
    have eq : d.f (act ρ s) = later d.f ρ (d.f (act σ s)) := by
      rw [←d.law,←comp,fix]
    have unroll : links d ρ ((s,t)::ls) ↔ d.f (act ρ s) = found (act ρ t) ∧ links d ρ ls := by
      simp [links]
    rw [unroll,ih,eq]
    cases h : pass d σ ls with
    | none => simp [pass,h,holds]
    | some q =>
      cases e : d.f (act σ s) with
      | missing => simp [pass,h,e,later,holds]
      | wait x => simp [pass,h,e,later,holds,insertExact]
      | found x => simp [pass,h,e,later,holds,model,solves,eq_comm,and_assoc]

theorem count (d : Family) (σ : Sub) (ls : Links) (q : Pass) (e : pass d σ ls = some q) :
    q.eqs.length + q.rest.length = ls.length := by
  induction ls generalizing q with
  | nil => simp [pass] at e; subst q; rfl
  | cons pair ls ih =>
    rcases pair with ⟨s,t⟩
    cases h : pass d σ ls with
    | none => simp [pass,h] at e
    | some r =>
      have z := ih r h
      cases a : d.f (act σ s) with
      | missing => simp [pass,h,a] at e
      | found x => simp [pass,h,a] at e; subst q; simp; omega
      | wait x =>
        simp [pass,h,a,insert] at e
        split at e <;> subst q <;> simp <;> omega
end Link
end ConstraintStudy
