import Foundations.Signatures.Group
import Foundations.Unifier
namespace CallStudy
namespace FunStudy
open Visible Short

-- Lambda bodies are opaque during initialisation. The surface pass
-- has already assigned hygienic binders, including any match argument.
-- Each reference has its own application-site argument and result types.
structure Ref where
  dest : Nat
  actual : Shape
  deriving Repr, DecidableEq

structure Code where
  signature : Header
  mono : Shape
  localFacts : Equations
  refs : List Ref
  bodyId : Nat
  deriving Repr, DecidableEq

-- Two source forms plus grouping and rejected eager forms. The evaluator
-- for a rejected form is a hypothetical strict language, for comparison.
inductive RHS where
  | literal (c : Code)
  | grouped (r : RHS)
  | lookup (id : Nat)
  | call (id : Nat)
  | before (first second : RHS)

inductive Member where
  | head (c : Code)
  | assigned (r : RHS)

def syntaxOf : Member → RHS
  | .head c => .literal c
  | .assigned r => r

def asLiteral : RHS → Option Code
  | .literal c => some c
  | .grouped r => asLiteral r
  | _ => none

abbrev Table := Nat → Option Code
abbrev Invoke := Table → Code → Option Code

def initial (env : Table) (invoke : Invoke) : RHS → Option Code
  | .literal c => some c
  | .grouped r => initial env invoke r
  | .lookup i => env i
  | .call i => (env i).bind (invoke env)
  | .before a b => (initial env invoke a).bind fun _ => initial env invoke b

theorem noEarlyRead {r : RHS} {c} (h : asLiteral r = some c)
    (env : Table) (invoke : Invoke) : initial env invoke r = some c := by
  induction r with
  | literal => exact h
  | grouped _ ih => exact ih h
  | lookup | call | before => contradiction

def collect (xs : List Member) := xs.mapM (fun m => asLiteral (syntaxOf m))

-- Each member sees an arbitrary table, possibly empty, and an arbitrary
-- invocation semantics. Accepted definitions succeed for any schedule.
theorem install (xs : List Member) (cs : List Code) (h : collect xs = some cs)
    (env : Member → Table) (invoke : Invoke) :
    xs.mapM (fun m => initial (env m) invoke (syntaxOf m)) = some cs := by
  induction xs generalizing cs with
  | nil => exact h
  | cons x xs ih =>
    cases e : asLiteral (syntaxOf x) with
    | none => simp [collect,List.mapM_cons,e] at h
    | some c =>
      cases l : collect xs with
      | none => simp [collect] at l; simp [collect,List.mapM_cons,e,l] at h
      | some rest =>
        have i := ih rest l
        have u := noEarlyRead e (env x) invoke
        unfold collect at l
        simp [collect,List.mapM_cons,e,l] at h
        subst cs
        simp [List.mapM_cons,i,u]

-- Alternative spellings can be mixed independently at each position.
def spell (lambda : Nat → Bool) (i : Nat) : List Code → List Member
  | [] => []
  | c::cs => (if lambda i then .assigned (.literal c) else .head c) ::
      spell lambda (i+1) cs

theorem recover (mode : Nat → Bool) (cs : List Code) (i : Nat) :
    collect (spell mode i cs) = some cs := by
  unfold collect
  induction cs generalizing i with
  | nil => rfl
  | cons c cs ih =>
    rw [spell,List.mapM_cons,ih]
    cases h : mode i <;> rfl

-- A function-returning call can force the very slot being installed.
-- f = g() and g = () => f. Installing g first is still insufficient.
def readF : Invoke := fun env _ => env 0

theorem reverseOrderFails (g : Code) :
    initial (fun _ => none) readF (.call 1) = none ∧
    initial (fun i => if i = 1 then some g else none) readF (.call 1) = none :=
  ⟨rfl,rfl⟩

theorem finishedAliasFails :
    initial (fun _ => none) readF (.lookup 0) = none := rfl

theorem delayIsEssential (body : Code) :
    asLiteral (.before (.call 0) (.literal body)) = none ∧
    asLiteral (.grouped (.literal body)) = some body := ⟨rfl,rfl⟩
end FunStudy
end CallStudy
