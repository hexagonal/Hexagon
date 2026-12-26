import Matching.Coverage.Matrix
namespace Lookup
open Visible Shape

-- Each number stands for a rigid outer type identity, not a runtime tag.
-- A flexible head is unknown. Parameters of a known owner may still be open.
def head : Shape → Option Nat
  | atom n => some n
  | hole _ => none
  | app a _ => head a

theorem stable (t : Shape) (s : Sub) (h : head t = some n) :
    head (act s t) = some n := by
  induction t with
  | hole => contradiction
  | atom => exact h
  | app a b ih => exact ih h

theorem forced (p : Check.Best ps s) (t : Shape) (n : Nat) :
    head (act s t) = some n ↔ ∀ u, solves u ps → head (act u t) = some n := by
  refine ⟨fun h u v => ?_,fun h => h s p.1⟩
  have e := stable _ u h
  rw [←comp,show act u ∘ s = u from funext (p.2 u v)] at e
  exact e

-- One site already passed lexical resolution and needs its position's
-- type. Every owner has at most one accessible answer. Its equations are
-- preallocated with fresh slots. A miss, collision or hidden case has none.
structure Task where
  subject : Shape
  entry : Nat → Option Equations

def readAt (s : Sub) (t : Task) := head (act s t.subject)
def met (relax : Bool) (s : Sub) (t : Task) :=
  match readAt s t with
  | none => relax = true
  | some n => ∃ es, t.entry n = some es ∧ solves s es

def models (relax : Bool) (ps : Equations) (ts : List Task) (s : Sub) :=
  solves s ps ∧ ∀ t ∈ ts, met relax s t

-- Residual variables remain variables in a partial solution. A circular
-- explanation can have a unique ground completion and still fail this test.
def admissible (ps : Equations) (ts : List Task) :=
  (∃ s, models true ps ts s) ∧ ∀ s, models true ps ts s → models false ps ts s

theorem permute (h : ∀ s, solves s ps ↔ solves s qs) (p : ts.Perm us) :
    admissible ps ts ↔ admissible qs us := by
  simp only [admissible,models,h,p.mem_iff]

theorem concat (xs ys : Equations) (s : Sub) :
    solves s (xs ++ ys) ↔ solves s xs ∧ solves s ys := by
  induction xs with
  | nil => simp [solves]
  | cons p xs ih => rcases p with ⟨x,y⟩; simp [solves,ih,and_assoc]

theorem step (p : Check.Best ps s) (perm : ts.Perm (t :: rest))
    (k : readAt s t = some n) (ans : t.entry n = some es)
    (r : Bool) (u : Sub) :
    models r ps ts u ↔ models r (ps ++ es) rest u := by
  by_cases a : solves u ps
  · have f : readAt u t = some n := (forced p t.subject n).mp k u a
    simp [models,perm.mem_iff,concat,a,met,f,ans]
  · simp [models,a,concat]

inductive Pick (s : Sub) (ts : List Task) where
  | no (blocked : ∀ t ∈ ts, readAt s t = none)
  | yes (t : Task) (rest : List Task) (n : Nat) (perm : ts.Perm (t :: rest))
      (known : readAt s t = some n)

def pick (s : Sub) : (ts : List Task) → Pick s ts
  | [] => .no (by simp)
  | t :: ts =>
    match h : readAt s t with
    | some n => .yes t ts n (.refl _) h
    | none =>
      match pick s ts with
      | .no b => .no (by intro a m; rcases List.mem_cons.mp m with rfl|r; exact h; exact b _ r)
      | .yes a rest n p k => .yes a (t::rest) n ((p.cons t).trans (.swap _ _ _)) k

-- A success returns equivalent ordinary equations and their MGU. No
-- result from equality dictionaries, guards or coverage was consulted.
inductive Result (ps : Equations) (ts : List Task) where
  | fail (no : ¬ admissible ps ts)
  | ok (qs : Equations) (s : Sub) (best : Check.Best qs s)
       (eqv : ∀ r u, models r ps ts u ↔ solves u qs)

def run (ps : Equations) (ts : List Task) : Result ps ts :=
  match solve ps with
  | .impossible bad => .fail (fun h => by obtain ⟨u,a⟩ := h.1; exact bad u a.1)
  | .ok s ok mgu =>
    match pick s ts with
    | .no stuck =>
      match ts with
      | [] => .ok ps s ⟨ok,mgu⟩ (by simp [models])
      | t :: more => .fail (by
        intro h
        have partialOk : models true ps (t::more) s :=
          ⟨ok, fun j m => by simp [met,stuck j m]⟩
        have e := (h.2 s partialOk).2 t List.mem_cons_self
        simp [met,stuck t List.mem_cons_self] at e)
    | .yes t rest n perm k =>
      match ans : t.entry n with
      | none => .fail (by
        rintro ⟨⟨u,a,b⟩,_⟩
        have f : readAt u t = some n := (forced ⟨ok,mgu⟩ t.subject n).mp k u a
        have e := b t (perm.mem_iff.mpr List.mem_cons_self)
        simp [met,f,ans] at e)
      | some es =>
        match run (ps ++ es) rest with
        | .fail no => .fail (by
          apply mt _ no
          simp only [admissible, step ⟨ok,mgu⟩ perm k ans, imp_self])
        | .ok qs u b e => .ok qs u b (fun r v =>
            (step ⟨ok,mgu⟩ perm k ans r v).trans (e r v))
termination_by ts.length
decreasing_by have h := perm.length_eq; simp at h; omega
end Lookup
