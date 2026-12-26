import Matching.Lookup.Lookup
import Patterns.Numerals.Typing
namespace OpenMatch
open Visible Shape Lookup

def passes (ps : Equations) (ts : List Task) :=
  match run ps ts with
  | .ok _ _ _ _ => True
  | .fail _ => False

theorem criterion (ps : Equations) (ts : List Task) :
    passes ps ts ↔ admissible ps ts := by
  unfold passes
  cases run ps ts with
  | fail h => simp [h]
  | ok qs s b e =>
    exact ⟨fun _ => ⟨⟨s,(e true s).mpr b.1⟩,fun u v =>
      (e false u).mpr ((e true u).mp v)⟩,fun _ => trivial⟩

theorem noGate (ps : Equations) : passes ps [] ↔ ∃ u, solves u ps := by
  simp [criterion,admissible,models]

theorem byMembership (ps : Equations) (s : Sub) :
    solves s ps ↔ ∀ p ∈ ps, act s p.1 = act s p.2 := by
  induction ps with
  | nil => simp [solves]
  | cons p ps ih => rcases p with ⟨a,b⟩; simp [solves,ih]

theorem order (eqs : ps.Perm qs) (jobs : ts.Perm us) :
    passes ps ts ↔ passes qs us := by
  rw [criterion,criterion]
  exact permute (by intro s; simp only [byMembership,eqs.mem_iff]) jobs

-- A successful lookup is fixed before instantiation, even for a task
-- beneath another pattern. All solutions have the same lookup owner.
theorem oneOwner (h : passes ps ts) (m : t ∈ ts) :
    ∃ n es, t.entry n = some es ∧ ∀ u, models false ps ts u →
      readAt u t = some n ∧ solves u es := by
  rw [criterion] at h
  cases run ps ts with
  | fail no => exact False.elim (no h)
  | ok qs s b e =>
    have atS := ((e false s).mpr b.1).2 t m
    cases k : readAt s t with
    | none => simp [met,k] at atS
    | some n =>
      simp only [met,k] at atS
      obtain ⟨es,a,_⟩ := atS
      refine ⟨n,es,a,fun u v => ?_⟩
      have atU : readAt u t = some n := (forced b t.subject n).mp k u ((e false u).mp v)
      have x := v.2 t m
      exact ⟨atU,by simpa [met,atU,a] using x⟩

-- Also permits arbitrary fixed predicates on instantiated type terms.
-- They are carried in the principal scheme. No inverse instance search.
abbrev Requests := List (Shape × (Shape → Prop))
def sat (s : Sub) (rs : Requests) := ∀ r ∈ rs, r.2 (act s r.1)
def qualify (s : Sub) (rs : Requests) : Requests :=
    rs.map fun r => (act s r.1,r.2)

theorem residual (s u : Sub) (rs : Requests) :
    sat u (qualify s rs) ↔ sat (act u ∘ s) rs := by
  simp only [sat,qualify,List.forall_mem_map,comp]

theorem post (ps : Equations) (s u : Sub) (h : solves s ps) :
    solves (act u ∘ s) ps := by
  rw [byMembership] at *
  intros e m
  rw [comp,comp,h e m]

theorem principal (h : passes ps ts) :
    ∃ s, models false ps ts s ∧ ∀ rs u,
      (models false ps ts u ∧ sat u rs) ↔
      ∃ v, u = act v ∘ s ∧ sat v (qualify s rs) := by
  rw [criterion] at h
  cases run ps ts with
  | fail no => exact False.elim (no h)
  | ok qs s b e =>
    refine ⟨s,(e false s).mpr b.1,fun rs u => ?_⟩
    rw [e]
    constructor
    · rintro ⟨v,z⟩
      have k : act u ∘ s = u := funext (b.2 u v)
      exact ⟨u,k.symm,by rw [residual,k]; exact z⟩
    · rintro ⟨v,rfl,q⟩
      exact ⟨post qs s v b.1,(residual ..).mp q⟩

-- Connect the earlier capability model directly. Requirements refer
-- to preallocated slots of the resolved pattern, never to chosen arms.
theorem numeric (h : passes ps ts) (b : Bool) (i : Shape → LiteralTyping.Carrier) :
    ∃ s, ∀ rs u, (models false ps ts u ∧ LiteralTyping.satisfies b i u rs) ↔
       ∃ v, u = act v ∘ s ∧ LiteralTyping.satisfies b i v (LiteralTyping.residual s rs) := by
  rw [criterion] at h
  cases run ps ts with
  | fail no => exact False.elim (no h)
  | ok qs s best e =>
    refine ⟨s,fun rs u => ?_⟩
    rw [e]
    exact LiteralTyping.solved b i qs rs s best.1 best.2 u

-- Coverage is checked over the visible finite shape abstraction AFTER
-- lookup and the external definition's type equations have settled.
def covered (ps : Equations) (ts : List Task) (f : Check.Form) (rows : List Check.Row) :=
  match run ps ts with
  | .ok _ s _ _ => Check.exhaustive f (Check.admitted s) rows
  | .fail _ => False

theorem coverage (ps : Equations) (ts : List Task) (f : Check.Form) (rows : List Check.Row) :
    covered ps ts f rows ↔ passes ps ts ∧
      ∀ u, models false ps ts u → Check.exhaustive f (Check.admitted u) rows := by
  unfold covered passes
  cases run ps ts with
  | fail => simp
  | ok qs s b e => simp only [true_and,e,Check.principal_check qs s b]
end OpenMatch
