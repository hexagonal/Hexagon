import Contracts.Positions

namespace Dep.Fields
open Dep.Param Dep.Recur Dep.Values
variable {n b k m : Nat}

-- On one dimension a written following arrow at a declared field
-- can depend only on the eligible inputs to that field so far.
-- x = captures (including an arbitrary maker); y = local inputs.
def follows (y : Env m) := ∃ i, y i = true
def Fits (s : Sol n k) (p : Env b) (body : Plan n b k m) (cap : Env n) (dom : Env m) :=
  ∀ x y, Slots.le x cap → Slots.le y dom → readAt s p x y body → follows y

-- The two axes are independent static summaries. In particular, a handler
-- that logs on failure contributes its own world effect even for quiet inputs.
-- Worst captures and quiet local inputs are the complete test.
-- Independently check domain inclusion and a written inlet on this axis.
theorem closedTest (s : Sol n k) (hs : AllAdd s) (p : Env b) (t : Plan n b k m)
    (cap : Env n) (dom : Env m) :
    Fits s p t cap dom ↔ readAt s p cap zero t = false := by
  constructor
  · intro h
    apply Bool.eq_false_iff.mpr
    intro loud
    obtain ⟨i,hi⟩ := h cap zero (fun _ => id) (by simp [Slots.le,zero]) loud
    exact Bool.false_ne_true hi
  · intro hush x y hx _ act
    apply Classical.byContradiction; intro absent
    have hy : y = zero := by
      funext i
      exact Bool.eq_false_iff.mpr fun h => absent ⟨i,h⟩
    subst y
    have sub : Slots.le (pair x (zero : Env m)) (pair cap (zero : Env m)) := by
      intro i; cases i using Fin.addCases with
      | left i => simpa only [left] using hx i
      | right i => simp only [right]; exact id
    have bad := monotone _ (additiveJoint s hs p t) _ _ sub
    simp only [jointRule,left,right,hush] at bad
    exact Bool.false_ne_true (bad act)

-- A single precomputed additive check before permission selection.
def quietArgs (caps : Fin n → Code b) : Fin (n+m) → Code b :=
  pair caps (fun _ => ⟨false, zero⟩)

def forbidden (g : G n b k) (body : Plan n b k m) (caps : Fin n → Code b) :=
  encode (probeAt g body (quietArgs caps))

theorem compileCheck (g : G n b k) (body : Plan n b k m) (caps : Fin n → Code b)
    (p : Env b) (dom : Env m) :
    (forbidden g body caps).run p = false ↔
    Fits (solve (frozen g p)) p body (fun i => (caps i).run p) dom := by
  rw [closedTest (solve (frozen g p)) (iterAdd _ _),forbidden,reconstruct _ (probeAdd _ _ _)]
  simp only [probeAt,jointRule,quietArgs,left,right]
  have off : (Code.mk false (zero : Env b)).run p = false := by simp [Code.run,zero]
  simp only [off]; rfl

-- Reading a field does not bind a single future caller to the getter.
-- Any sequence of admitted local calls may reuse the same closed value.
theorem repeated (s : Sol n k) (p : Env b) (t : Plan n b k m) (cap : Env n) (dom : Env m)
    (ok : Fits s p t cap dom) (x : Env n) (hx : Slots.le x cap)
    (calls : List (Env m)) (allowed : ∀ y ∈ calls, Slots.le y dom) :
    (∃ y ∈ calls, readAt s p x y t) → ∃ y ∈ calls, follows y := by
  rintro ⟨y,mem,act⟩
  exact ⟨y,mem,ok x y hx (allowed y mem) act⟩

-- Same type shape, three different contracts.
def runner : Plan 1 0 1 1 := .fresh 0
def hidden : Plan 1 0 1 1 := .held (.arg 0)
def either : Plan 1 0 1 1 := .choice runner hidden
def sol := solve (frozen fwd zero)
theorem examples :
    Fits sol zero runner allOn allOn ∧
    ¬ Fits sol zero hidden allOn allOn ∧
    ¬ Fits sol zero either allOn allOn ∧
    Fits sol zero either zero allOn ∧
    Fits sol zero alias allOn allOn ∧
    ¬ Fits sol zero broad allOn allOn := by
  simp only [closedTest sol (iterAdd _ _)]
  decide

-- A maker-relative result may follow an enclosing callback even though
-- the identical value cannot satisfy a closed field promise.
theorem outerOnly :
    (∀ x y, readAt sol zero x y hidden → follows x ∨ follows y) ∧
    ¬ Fits sol zero hidden allOn allOn := by
  refine ⟨?_, examples.2.1⟩
  intro x y h
  exact .inl ⟨0,h⟩

-- Knowing only the maximum misses the distinction. A wider constant
-- contract also loses a quiet use even when the stored body is safe.
theorem quietWitness :
    readAt sol zero allOn allOn runner = readAt sol zero allOn allOn hidden ∧
    readAt sol zero allOn zero runner = false ∧
    readAt sol zero allOn zero hidden = true ∧
    readAt sol zero allOn zero broad = true := by decide

end Dep.Fields
