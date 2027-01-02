import EffectInference.Recursive
namespace Dep.Knot
open Dep.Ties
variable {n k b : Nat}

-- Distinct coordinates for independent inputs. The elaborator supplies
-- this layout on already resolved, padded signatures.
abbrev Layout (n k b : Nat) := Fin k → Fin n → Fin b
def localEnv (a : Layout n k b) (j : Fin k) (x : Env b) : Env n := fun i => x (a j i)

def row (g : Block n k) (d : Axis) (a : Layout n k b) (j : Fin k) (p : Expr n k) :=
  encode (fun x => effect g d p (localEnv a j x))

theorem rowAt (g : Block n k) (d : Axis) (a : Layout n k b) (j : Fin k)
    (p : Expr n k) (x : Env b) :
    (row g d a j p).run x = effect g d p (localEnv a j x) :=
  congrFun (reconstruct _ (fun y z => additive g d p (localEnv a j y) (localEnv a j z))) x

def empty : Scheme b := ⟨[],[]⟩
def combine (f : Fin n → Scheme b) (l : List (Fin n)) : Scheme b :=
  l.foldr (fun i rest => plus (f i) rest) empty
def every (f : Fin n → Scheme b) := combine f (List.finRange n)

theorem everyIff (f : Fin n → Scheme b) (x : Env b) :
    valid (every f) x ↔ ∀ i, valid (f i) x := by
  have h (l : List (Fin n)) : valid (combine f l) x ↔ ∀ i ∈ l, valid (f i) x := by
    induction l with
    | nil => simp [combine,empty,valid]
    | cons i l ih =>
      change valid (plus (f i) (combine f l)) x ↔ _
      rw [merged,ih]
      simp
  simpa [every] using h (List.finRange n)

def requireBit (q : Code b) : Option Bool → Scheme b
  | none => empty
  | some false => ⟨[⟨q,none⟩],[]⟩
  | some true => ⟨[],[q]⟩

theorem requireIff (q : Code b) (x : Env b) (w : Option Bool) :
    valid (requireBit q w) x ↔ ∀ z, w = some z → q.run x = z := by
  cases w with
  | none => simp [requireBit,empty,valid]
  | some z => cases z <;> simp [requireBit,valid,respectsEdge,limit]

-- Each delayed argument is analysed at its origin. The edge to the
-- receiving domain is required even if the member ignores the argument.
def obligations (g : Block n k) (d : Axis) (a : Layout n k b) (j : Fin k) :
    Expr n k → Scheme b
  | .prim _ | .invoke _ => empty
  | .call t args => every fun i => plus
      ⟨[⟨row g d a j (args i),some (a t i)⟩],[]⟩ (obligations g d a j (args i))
  | .seq p q | .either p q | .protect _ p q =>
      plus (obligations g d a j p) (obligations g d a j q)
  | .require w p => plus (requireBit (row g d a j p) (w d)) (obligations g d a j p)

def legal (g : Block n k) (d : Axis) (a : Layout n k b) (j : Fin k) (x : Env b) :
    Expr n k → Prop
  | .prim _ | .invoke _ => True
  | .call t args => ∀ i, (effect g d (args i) (localEnv a j x) → x (a t i)) ∧
      legal g d a j x (args i)
  | .seq p q | .either p q | .protect _ p q =>
      legal g d a j x p ∧ legal g d a j x q
  | .require w p => (∀ z, w d = some z → effect g d p (localEnv a j x) = z) ∧
      legal g d a j x p

theorem compiled (g : Block n k) (d : Axis) (a : Layout n k b) (j : Fin k)
    (x : Env b) (p : Expr n k) :
    valid (obligations g d a j p) x ↔ legal g d a j x p := by
  induction p with
  | prim _ | invoke _ => simp [obligations,empty,valid,legal]
  | call t args ih =>
    simp only [obligations,everyIff,merged,ih,legal]
    simp [valid,respectsEdge,limit,rowAt]
  | seq _ _ ip iq | either _ _ ip iq | protect _ _ _ ip iq =>
    simp only [obligations,merged,legal,ip,iq]
  | require _ _ ih => simp only [obligations,merged,requireIff,rowAt,legal,ih]

def graph (g : Block n k) (d : Axis) (a : Layout n k b) (headers : Scheme b) :=
  plus headers (every fun j => obligations g d a j (g j))
def allowed (g : Block n k) (d : Axis) (a : Layout n k b) (headers : Scheme b) (x : Env b) :=
  valid headers x ∧ ∀ j, legal g d a j x (g j)

theorem full (g : Block n k) (d : Axis) (a : Layout n k b) (headers : Scheme b) (x : Env b) :
    valid (graph g d a headers) x ↔ allowed g d a headers x := by
  simp only [graph,merged,everyIff,compiled,allowed]

theorem decides (g : Block n k) (d : Axis) (a : Layout n k b) (headers : Scheme b) :
    works (graph g d a headers) ↔ ∃ x, allowed g d a headers x := by
  simp only [works,exactCheck,full]

theorem maximal (g : Block n k) (d : Axis) (a : Layout n k b) (headers : Scheme b)
    (x : Env b) (h : allowed g d a headers x) :
    allowed g d a headers (top (graph g d a headers)) ∧
    Slots.le x (top (graph g d a headers)) := by
  have v := (full _ _ _ _ _).mpr h
  exact ⟨(full _ _ _ _ _).mp (greatest _ v),retained _ v b⟩

-- Domination is preserved across a recursive call, including calls
-- underneath a protection or a lambda. Observe only the argument
-- behaviour allowed by the caller's actual input bound.
theorem transfer (g : Block n k) (d : Axis) (a : Layout n k b) (j t : Fin k)
    (x : Env b) (args : Fin n → Expr n k) (law : legal g d a j x (.call t args))
    (z : Env n) (within : Slots.le z (localEnv a j x)) :
    Slots.le (fun i => effect g d (args i) z) (localEnv a t x) := by
  rw [legal] at law
  exact fun i h => (law i).1 (monotone _ (additive _ _ _) _ _ within h)

theorem quiet (g : Block n k) (d : Axis) (a : Layout n k b) (j : Fin k)
    (x : Env b) (w : Axis → Option Bool) (p : Expr n k)
    (law : legal g d a j x (.require w p)) (q : w d = some false)
    (fuel : Nat) (cb : Allowed n) (ok : bounded d cb (localEnv a j x))
    (o : Obs) (h : run (unfoldAt g fuel) cb p o) : o.bit d = false := by
  rw [legal] at law
  exact Bool.eq_false_iff.mpr fun on => Bool.false_ne_true
    ((law.1 false q).symm.trans (bodySound g d _ (sound _ _ _) _ _ ok _ o h on))
end Dep.Knot
