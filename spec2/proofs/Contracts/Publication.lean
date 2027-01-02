import Effects.Examples
import Effects.Relative
namespace Dep.Boundary
open Dep.Review
variable {n k : Nat}

-- One already resolved, positive invocation. Plain includes forwarding a
-- value through a fresh type variable. No new callback contract at a pass.
-- Choice selects one of two function values. Its own evaluation is separate.
inductive Expr (n k : Nat)
  | body (p : Body n k)
  | pass (e : Expr n k)
  | choice (l r : Expr n k)
  | ascribe (e : Expr n k) (face : Interface n)

def joinCode (a b : Code n) := encode (fun x => a.run x || b.run x)
theorem joinRun (a b : Code n) (x : Env n) :
    (joinCode a b).run x = (a.run x || b.run x) :=
  merged ⟨allOn,a⟩ ⟨allOn,b⟩ x

def summary (g : Defs n k) : Expr n k → Interface n
  | .body p => infer g p
  | .pass e => summary g e
  | .choice l r => fun d => joinCode (summary g l d) (summary g r d)
  | .ascribe _ f => f

def valid (g : Defs n k) (c : Inputs n) : Expr n k → Prop
  | .body _ => True
  | .pass e => valid g c e
  | .choice l r => valid g c l ∧ valid g c r
  | .ascribe e f => valid g c e ∧ check .read (summary g e) f c

-- Independent constraints on a permissible positive summary. A written
-- interface sets a floor for clients, even for a quieter implementation.
def bounds (g : Defs n k) (d : Axis) (x : Env n) (hi : Bool) : Expr n k → Prop
  | .body p => report g p d x → hi
  | .pass e => bounds g d x hi e
  | .choice l r => bounds g d x hi l ∧ bounds g d x hi r
  | .ascribe e f => bounds g d x hi e ∧ ((f d).run x → hi)

theorem leastPublic (g : Defs n k) (c : Inputs n) (e : Expr n k) (ok : valid g c e)
    (d : Axis) (x : Env n) (hx : Slots.le x (c d)) (hi : Bool) :
    bounds g d x hi e ↔ ((summary g e d).run x → hi) := by
  induction e with
  | body p => simp [bounds,summary,infer,publish]
  | pass e ih => exact ih ok
  | choice l r il ir =>
    simp only [valid] at ok
    rw [bounds,il ok.1,ir ok.2,summary,joinRun,Bool.or_eq_true]
    grind
  | ascribe e f ih =>
    simp only [valid] at ok
    have b : (summary g e d).run x → (f d).run x :=
      (check_iff _ _ _ _).mp ok.2 d x hx
    rw [bounds,ih ok.1,summary]
    exact ⟨And.right,fun h => ⟨h ∘ b,h⟩⟩

inductive Uses (p : Body n k) : Expr n k → Prop
  | here : Uses p (.body p)
  | pass {e} : Uses p e → Uses p (.pass e)
  | left {l r} : Uses p l → Uses p (.choice l r)
  | right {l r} : Uses p r → Uses p (.choice l r)
  | written {e f} : Uses p e → Uses p (.ascribe e f)

theorem publicSound (g : Defs n k) (c : Inputs n) (e : Expr n k) (ok : valid g c e)
    (d : Axis) (x : Env n) (hx : Slots.le x (c d))
    {p : Body n k} (chosen : Uses p e) {cb : Allowed n} {o : Obs} (r : Runs g cb p o)
    (hc : ∀ i v, cb i v → v.bit d → x i) (seen : o.bit d) : (summary g e d).run x := by
  have step : ∀ hi, bounds g d x hi e → hi = true := by
    intro hi
    clear ok
    induction chosen with
    | here => exact fun h => h (sound r d x hc seen)
    | pass _ ih => exact ih
    | left _ ih | written _ ih => simp only [bounds]; exact fun h => ih h.1
    | right _ ih => simp only [bounds]; exact fun h => ih h.2
  exact step _ ((leastPublic _ _ _ ok d x hx _).mpr id)

-- Canonical example for the failure dimension. On the world axis
-- validation cannot write. Its bit is capped off.
def domain : Inputs 2 := fun d => if d == .world then single 1 else allOn
def returns : Expr 2 0 := .pass (.pass (.body Table.x))
def written : Expr 2 0 := .ascribe returns oldRegister

theorem exposes :
    valid noDefs domain written ∧
    call (summary noDefs returns) validateEvent .bare ∧
    ¬ call (summary noDefs written) validateEvent .bare ∧
    call (summary noDefs written) validateEvent .fail := by
  simp only [valid,written,returns]
  decide

theorem choiceNeedsBoth :
    ¬ call (summary noDefs (.choice (.body Table.x) (.body Table.y))) Table.right .bare ∧
    call (summary noDefs (.choice (.body Table.x) (.body Table.y))) Table.right .bang := by decide

end Dep.Boundary
