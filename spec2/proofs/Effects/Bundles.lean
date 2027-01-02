import Contracts.Domain

namespace Dep.Chapters
open Slots
variable {n m : Nat}

-- A single effect dimension. A leaf is a resolved, independent invocation
-- or a fixed bound. Pair represents a finite product split. Factory keeps
-- obtaining the product separate from using a selected result.
inductive Bundle (n : Nat) where
  | leaf (a : Code n)
  | pair (l r : Bundle n)
  | factory (start : Code n) (result : Bundle n)

inductive Observe : Bundle n → Type where
  | invoke {a} : Observe (.leaf a)
  | left {a b} (p : Observe a) : Observe (.pair a b)
  | right {a b} (p : Observe b) : Observe (.pair a b)
  | obtain {f a} : Observe (.factory f a)
  | continueWith {f a} (p : Observe a) : Observe (.factory f a)

def bound {t : Bundle n} (p : Observe t) (x : Env n) : Bool :=
  match p with
  | .invoke (a:=c) => c.run x
  | .left q => bound q x
  | .right q => bound q x
  | .obtain (f:=c) => c.run x
  | .continueWith (f:=c) q => c.run x || bound q x

theorem stillAdditive {t : Bundle n} (p : Observe t) : Additive (bound p) := by
  induction p with
  | invoke | obtain => exact codeAdd _
  | left _ ih | right _ ih => exact ih
  | continueWith q ih =>
    intro x y
    simp only [bound]
    rw [codeAdd,ih]
    grind

-- A trace may stop at acquisition. A latent action is not automatically run.
inductive Trace (x : Env n) : {t : Bundle n} → Observe t → Bool → Prop where
  | invoke {a : Code n} {e : Bool} (h : e → a.run x) : Trace x (.invoke (a:=a)) e
  | left {a b : Bundle n} {p : Observe a} {e : Bool} (h : Trace x p e) :
      Trace x (.left (b:=b) p) e
  | right {a b : Bundle n} {p : Observe b} {e : Bool} (h : Trace x p e) :
      Trace x (.right (a:=a) p) e
  | obtain {a : Bundle n} {f : Code n} {e : Bool} (h : e → f.run x) :
      Trace x (.obtain (a:=a) (f:=f)) e
  | stopped {a : Bundle n} {p : Observe a} {f : Code n} {e : Bool} (h : e → f.run x) :
      Trace x (.continueWith (f:=f) p) e
  | next {a : Bundle n} {p : Observe a} {f : Code n} {e y : Bool}
      (h : e → f.run x) (rest : Trace x p y) :
      Trace x (.continueWith (f:=f) p) (e || y)

theorem observed {t : Bundle n} {p : Observe t} {x : Env n} {e : Bool}
    (tr : Trace x p e) : e → bound p x := by
  induction tr with
  | invoke h | obtain h => exact h
  | left _ ih | right _ ih => exact ih
  | stopped h => intro v; simp [bound,h v]
  | next h _ ih => simp only [bound,Bool.or_eq_true]; exact Or.imp h ih

-- Substitution from any common caller layout, including repeated arguments.
theorem throughProducts {t : Bundle n} (p : Observe t) (args : Fin n → Code m) :
    Additive (fun y => bound p (fun i => (args i).run y)) :=
  Dep.subst _ (stillAdditive p) _ (fun i => codeAdd (args i))

theorem boundedProjection {t : Bundle n} {p : Observe t} {x cap' : Env n} {e : Bool}
    (tr : Trace x p e) (ok : le x cap') (v : e) : bound p cap' :=
  monotone _ (stillAdditive p) _ _ ok (observed tr v)

-- A calling context may use the result of a callback on any allowed inputs.
-- Close those inputs at their maximum while retaining outer captured effects.
def measured (f : Env n → Env m → Bool) (cap' : Env m) : Rule n :=
  fun x => f x cap'

theorem measuredAdd (f : Env n → Env m → Bool)
    (h : ∀ x y a b, f (union x y) (union a b) = (f x a || f y b)) (cap' : Env m) :
    Additive (measured f cap') := by
  intro x y
  have eq : union cap' cap' = cap' := by funext j; simp [union]
  simpa only [eq,measured] using h x y cap' cap'

theorem measureDomain (f : Env n → Env m → Bool)
    (h : ∀ x, Additive (f x)) (cap' : Env m) (x : Env n) (b : Bool) :
    (measured f cap' x → b) ↔ (∀ y, le y cap' → f x y → b) :=
  ⟨fun p y a u => p (monotone _ (h x) y _ a u),fun p => p cap' (fun _ => id)⟩

def bit (i : Fin n) : Code n := ⟨false,single i⟩
def pack : Bundle 2 := .pair (.leaf (bit 0)) (.leaf (bit 1))
def onlyRun : Observe pack := .left .invoke
def returned : Bundle 3 := .factory (bit 0) (.pair (.leaf (bit 1)) (.leaf (bit 2)))
def readRun : Observe returned := .continueWith (.left .invoke)
theorem observeBit (i : Fin n) (x : Env n) : (bit i).run x = x i := by
  apply Bool.eq_iff_iff.mpr
  simp [run_iff,bit,single]
theorem package (x : Env 2) : bound onlyRun x = x 0 := observeBit _ _
theorem stages (x : Env 3) : bound readRun x = (x 0 || x 1) := by
  simp [readRun,bound,observeBit]
theorem productGain :
    bound onlyRun (single 1) = false ∧ bound onlyRun allOn = true ∧
    bound readRun (single 2) = false ∧ bound readRun (single 0) = true ∧
    bound readRun (single 1) = true := by decide

-- Two possible suppliers sharing a single interface. Looking only at the
-- most recent / first supplier would lose an effect.
theorem mixed (x y : Env 2) :
    bound onlyRun (union x y) = (x 0 || y 0) := package _
end Dep.Chapters
