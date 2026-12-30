import Calls.Schemes
namespace CallStudy
namespace Spine
-- One known shape, either scalar or a fixed permitted stored wrapper path.
-- 0 Nat, 1 Int, 2 Dec, 3 Rat. Optional targets indicate an external request.
abbrev T := Fin 4
def fits (s : Bool) (x y : T) := Friendly.view s x.val y.val
instance (s) (x y : T) : Decidable (fits s x y) := by unfold fits; infer_instance
def check (s : Bool) (x y : T) := if fits s x y then some y else none
theorem checkOk (s x y t) : check s x y = some t ↔ fits s x y ∧ y = t := by
  simp [check]
theorem self (s x) : check s x x = some x :=
  (checkOk ..).mpr ⟨Friendly.refl ..,rfl⟩

-- With two already produced operands the ordinary result is the least
-- permitted destination. Dec and Rat have no common stored view.
def joinAt (s : Bool) (x y : T) :=
  if fits s x y then some y else if fits s y x then some x else none
def least (s : Bool) (x y t : T) :=
  fits s x t ∧ fits s y t ∧ ∀ u, fits s x u → fits s y u → fits s t u
theorem joinOk (s x y t) : joinAt s x y = some t ↔ least s x y t := by
  unfold joinAt least fits Friendly.view
  split <;> grind
theorem swap (s x y) : joinAt s x y = joinAt s y x := by
  apply Option.ext; intro t
  rw [joinOk,joinOk]; unfold least; grind

-- A supplied leaf knows its result before waiting bodies. A waiting leaf
-- checks one body with a candidate shared type. The unconstrained fallback
-- here is a known least result from the body, never a numeral default.
structure Body where
  source : T
  reads : List T := []
def body (b : Body) (d : Option T) : Option T :=
  let t := d.getD b.source
  if fits false b.source t ∧ (∀ r ∈ b.reads, fits false t r) then some t else none

-- A plan has either completed or a single pending check. No pending check
-- is run to inspect whether a plan is complete.
inductive Plan where
  | ready (raw : Option T)
  | wait (resolve : Option T → Option T)
open Plan
def useAt (s : Bool) (p : Plan) (d : Option T) : Option T :=
  match p,d with
  | ready r,none => r
  | ready r,some t => r.bind (fun u => check s u t)
  | wait f,d => f d
def combine (s : Bool) (p q : Plan) (d : Option T) := do
  let x ← useAt s p d
  let y ← useAt s q d
  joinAt s x y
def both (s : Bool) (p q : Plan) : Plan :=
  match p,q with
  | ready _,ready _ => ready (combine s p q none)
  | _,_ => wait (combine s p q)
-- Ordinary generic signature a -> a. A completed argument fixes the
-- instantiation. A pending argument receives the destination if present.
def same (s : Bool) (p : Plan) : Plan :=
  match p with
  | ready _ => ready (useAt s p none)
  | wait _ => wait (fun d => useAt s p d)
-- A fresh forwarding body with unrelated input and output at the header.
-- Only the result of the body can use the outer destination.
def forward (s : Bool) (p : Plan) : Plan :=
  wait fun d => useAt s (ready (useAt s p none)) d
def completeAt (s : Bool) (p : Plan) := ready (useAt s p none)
def require (s : Bool) (p : Plan) (t : T) := ready (useAt s p (some t))

theorem samePlan (s p) : same s p = p := by cases p <;> rfl
theorem finished (s p d) : useAt s (forward s p) d = useAt s (completeAt s p) d := by cases d <;> rfl
theorem bound (s p x) : useAt s (completeAt s p) (some x) =
    (useAt s p none).bind (fun t => check s t x) := rfl
theorem commutes (s p q d) : combine s p q d = combine s q p d := by
  unfold combine
  cases useAt s p d <;> cases useAt s q d <;> simp [swap s]
theorem ordering (s p q) : both s p q = both s q p := by
  have h : combine s p q = combine s q p := funext (commutes s p q)
  cases p <;> cases q <;> simp only [both,h]

inductive Expr where
  | done (x : T)
  | unfinished (b : Body)
  | linked (e : Expr)
  | deferred (e : Expr)
  | completed (e : Expr)
  | fixed (x : T) (e : Expr)
  | merge (p q : Expr)
open Expr
def plan (s : Bool) : Expr → Plan
  | done x => ready (some x)
  | unfinished b => wait (body b)
  | linked e => same s (plan s e)
  | deferred e => forward s (plan s e)
  | completed e => completeAt s (plan s e)
  | fixed x e => require s (plan s e) x
  | merge p q => both s (plan s p) (plan s q)
def run (s : Bool) (e : Expr) := useAt s (plan s e)
def chain : Nat → Expr → Expr
  | 0,e => e
  | n+1,e => linked (chain n e)
theorem arbitraryDepth (s n e) : plan s (chain n e) = plan s e := by
  induction n <;> simp_all [chain,plan,samePlan]
theorem bothOrders (s p q) : plan s (merge p q) = plan s (merge q p) := by simp only [plan]; exact ordering ..
end Spine
end CallStudy
