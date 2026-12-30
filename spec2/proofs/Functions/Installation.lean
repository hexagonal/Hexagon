namespace CallStudy
namespace Installation

-- Header types, coverage, names and arities of the original applications
-- have been checked. A code index identifies the entire delayed body.
structure Closure where
  arity : Nat
  code : Nat
  deriving DecidableEq

inductive Form where
  | header (c : Closure)
  | lambda (c : Closure)
  | cases (code : Nat)
  | grouping (body : Form)
  | call (holes : Nat) (piped : Bool) (code : Nat)
  | alias (name : Nat)
  | initialiser (code : Nat)
  deriving DecidableEq

-- The capture count is the number of direct holes before pipe placement.
def direct : Form → Option Closure
  | .header c | .lambda c => some c
  | .cases k => some ⟨1,k⟩
  | .grouping f => direct f
  | .call (n+1) false k => some ⟨n+1,k⟩
  | _ => none

abbrev Env := Nat → Option Closure
abbrev Action := Nat → Env → Option Closure

-- Allow arbitrary behaviour for computations executed at installation.
-- Invalid many-hole stages have no operational reading.
def evaluate (run : Action) (env : Env) : Form → Option Closure
  | .header c | .lambda c => some c
  | .cases k => some ⟨1,k⟩
  | .grouping f => evaluate run env f
  | .call (n+1) false k => some ⟨n+1,k⟩
  | .call 0 _ k | .call 1 true k | .initialiser k => run k env
  | .alias i => env i
  | .call (_+2) true _ => none

theorem delayed (f c) (a : direct f = some c) (run env) :
    evaluate run env f = some c := by
  induction f with
  | grouping f ih => exact ih a
  | call n p k => cases n <;> cases p <;> simp_all [direct,evaluate]
  | _ => simp_all [direct,evaluate]

-- An implementation may expose any partial knot internally during
-- installation. After installation, the same body index can resolve
-- its recursive references through the completed table.
def install (run : Action) (partialEnv : List Closure → Env) :
    List Form → List Closure → Option (List Closure)
  | [], acc => some acc
  | f::fs, acc => do
      let c ← evaluate run (partialEnv acc) f
      install run partialEnv fs (acc ++ [c])

theorem full (fs cs) (h : fs.mapM direct = some cs) (run env acc) :
    install run env fs acc = some (acc ++ cs) := by
  induction fs generalizing cs acc with
  | nil => simp [List.mapM_nil] at h; simp [install,h]
  | cons f fs ih =>
    cases a : direct f with
    | none => simp [a] at h
    | some c =>
      cases b : fs.mapM direct with
      | none => simp [a,b] at h
      | some tail =>
        simp [a,b] at h
        subst cs
        simp [install,delayed f c a,ih tail b]

theorem independent (fs cs) (h : fs.mapM direct = some cs) (r s e f) :
    install r e fs [] = install s f fs [] := by
  rw [full fs cs h,full fs cs h]

theorem pipe (n k) : direct (.call n true k) = none := by
  cases n <;> rfl

theorem capture (n k) :
    direct (.call (n+1) false k) = direct (.lambda ⟨n+1,k⟩) := rfl

theorem aliasReads (i c run) :
    evaluate run (fun _ => none) (.alias i) ≠
    evaluate run (fun _ => some c) (.alias i) := by simp [evaluate]

theorem eagerReads (i c) :
    evaluate (fun k e => e k) (fun _ => none) (.call 1 true i) ≠
    evaluate (fun k e => e k) (fun _ => some c) (.call 1 true i) := by simp [evaluate]

#guard direct (.grouping (.cases 9)) == some ⟨1,9⟩
#guard direct (.call 2 false 7) == some ⟨2,7⟩
#guard direct (.call 0 false 7) == none
#guard direct (.call 1 true 7) == none
#guard direct (.alias 0) == none
#guard direct (.initialiser 4) == none
end Installation
end CallStudy
