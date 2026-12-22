namespace Execution
inductive Mode where | dev | prod
inductive Event where | world (n : Nat) | line (n : Nat)
  deriving DecidableEq, Repr
inductive Exit where | ok (v : Nat) | fail (e : Nat) | fault (e : Nat) | diverge
  deriving DecidableEq, Repr
structure Run where
  events : List Event
  cell : Nat
  result : Exit
  deriving DecidableEq, Repr

-- A diagnostic can see the enclosing cell and implementation information.
-- It has no world actions, storage output, expected failure or returned data.
inductive End where | done | fault (e : Nat) | diverge
abbrev Diagnostic := Nat → Nat → List Nat × End
def diagnose (d : Diagnostic) (info cell : Nat) : Run :=
  let (xs,last) := d info cell
  ⟨xs.map Event.line, cell, match last with
   | .done => .ok 0 | .fault e => .fault e | .diverge => .diverge⟩

-- Zero represents the unique Unit result in command positions.
inductive P where
  | exit (out : Exit)
  | read
  | assign (rhs : P)
  | emit (n : Nat)
  | debug (body : Diagnostic)
  | seq (a b : P)
  | catchFault (a b : P)

def store (r : Run) : Run :=
  match r.result with
  | .ok n => ⟨r.events,n,.ok 0⟩
  | _ => r

def join (a b : Run) : Run := {b with events := a.events ++ b.events}

def run (m : Mode) (i : Nat) : P → Nat → Run
  | .exit e,s => ⟨[],s,e⟩
  | .read,s => ⟨[],s,.ok s⟩
  | .assign p,s => store (run m i p s)
  | .emit n,s => ⟨[.world n],s,.ok 0⟩
  | .debug d,s => match m with
    | .dev => diagnose d i s
    | .prod => ⟨[],s,.ok 0⟩
  | .seq p q,s =>
    let a := run m i p s
    match a.result with
    | .ok _ => join a (run m i q a.cell)
    | _ => a
  | .catchFault p q,s =>
    let a := run m i p s
    match a.result with
    | .fault _ => join a (run m i q a.cell)
    | _ => a

def erase : P → P
  | .debug _ => .exit (.ok 0)
  | .seq a b => .seq (erase a) (erase b)
  | .assign p => .assign (erase p)
  | .catchFault a b => .catchFault (erase a) (erase b)
  | p => p

-- No restriction on a diagnostic's dependence on stack information.
theorem erasure (p : P) (i j s : Nat) :
    run .prod i p s = run .dev j (erase p) s := by
  induction p generalizing s <;> simp_all [erase,run]

theorem independent (p : P) (i j s : Nat) :
    run .prod i p s = run .prod j p s :=
  (erasure p i 0 s).trans (erasure p j 0 s).symm

theorem isolated (d : Diagnostic) (i s : Nat) :
    (run .dev i (.debug d) s).cell = s ∧
    (∀ n, Event.world n ∉ (run .dev i (.debug d) s).events) := by
  simp [run,diagnose]

theorem assignment (m : Mode) (i s : Nat) (rhs : P) :
    let r := run m i rhs s
    (run m i (.assign rhs) s) =
      match r.result with
      | .ok n => ⟨r.events,n,.ok 0⟩
      | _ => r := by rfl

theorem effectsRemain (m : Mode) (i s n code : Nat) :
    run m i (.catchFault (.assign (.seq (.assign (.exit (.ok n))) (.exit (.fault code)))) .read) s =
    ⟨[],n,.ok n⟩ := rfl

def log5 : P := .debug (fun _ _ => ([5],.done))
def two : P := .seq log5 (.seq log5 (.exit (.ok 20)))
def one : P := .seq log5 (.exit (.ok 20))
theorem sharing (i s : Nat) :
    run .prod i two s = run .prod i one s ∧
    run .dev i two s ≠ run .dev i one s := by
  exact ⟨rfl,by simp [two,one,log5,run,diagnose,join]⟩

def recover : P :=
  .catchFault (.seq (.debug (fun n _ => ([],if n = 0 then .done else .fault 5))) (.emit 1)) (.emit 2)

-- Filtering lines from a completed development execution is insufficient.
theorem handling (s : Nat) :
    run .dev 1 recover s = ⟨[.world 2],s,.ok 0⟩ ∧
    run .dev 0 recover s = ⟨[.world 1],s,.ok 0⟩ ∧
    run .prod 1 recover s = ⟨[.world 1],s,.ok 0⟩ := by exact ⟨rfl,rfl,rfl⟩

theorem skipDivergence (i s : Nat) :
    let p := P.seq (.debug fun _ _ => ([],.diverge)) (.emit 1)
    run .dev i p s = ⟨[],s,.diverge⟩ ∧ run .prod i p s = ⟨[.world 1],s,.ok 0⟩ :=
  ⟨rfl,rfl⟩
end Execution
