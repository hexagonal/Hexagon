import Std
namespace Bridge
-- A finite observation records an ordered trace and one exit. Event labels
-- stand for observable world actions and their responses. Parametric over
-- expected-exception and fault payloads, which may include declaration IDs.
inductive Exit (E F A : Type)
  | ret (a : A)
  | raised (e : E)
  | fault (f : F)
  | diverged
  deriving DecidableEq, Repr

abbrev Run (E F A : Type) := List Nat × Exit E F A
abbrev Thrown (E F : Type) := Sum E F
abbrev Saved (E F A : Type) := Except (Thrown E F) A

variable {E F A B D : Type}

def pureRun (a : A) : Run E F A := ([], .ret a)
def next (m : Run E F A) (k : A → Run E F B) : Run E F B :=
  match m with
  | (tr,.ret a) => (tr ++ (k a).1, (k a).2)
  | (tr,.raised e) => (tr,.raised e)
  | (tr,.fault f) => (tr,.fault f)
  | (tr,.diverged) => (tr,.diverged)

def capture (m : Run E F A) : Run E F (Saved E F A) :=
  (m.1, match m.2 with
    | .ret a => .ret (.ok a)
    | .raised e => .ret (.error (.inl e))
    | .fault f => .fault f
    | .diverged => .diverged)

def release : Saved E F A → Run E F A
  | .ok a => pureRun a
  | .error (.inl e) => ([],.raised e)
  | .error (.inr f) => ([],.fault f)

def safe : Saved E F A → Prop
  | .error (.inr _) => False
  | _ => True

theorem trace (m : Run E F A) : (capture m).1 = m.1 := rfl

theorem captured (m : Run E F A) :
    (∀ e, (capture m).2 ≠ .raised e) ∧
    (∀ a, (capture m).2 = .ret a → safe a) ∧
    (∀ f, (capture m).2 = .fault f ↔ m.2 = .fault f) ∧
    ((capture m).2 = .diverged ↔ m.2 = .diverged) := by
  rcases m with ⟨t, x⟩
  cases x <;> simp [capture,safe]

theorem restore (m : Run E F A) : next (capture m) release = m := by
  rcases m with ⟨t,x⟩
  cases x <;> simp [next,capture,release,pureRun]

theorem converse (r : Saved E F A) :
    capture (release r) = pureRun r ↔ safe r := by
  cases r with
  | ok => simp [capture,release,pureRun,safe]
  | error x => cases x <;> simp [capture,release,pureRun,safe]

theorem manualFault (f : F) :
    capture (release (.error (.inr f) : Saved E F A)) = ([],.fault f) := rfl

-- A static arrow containing a failure bit need not raise on this run.
-- Only the release of a raised expected exception contributes failure.
def raises (m : Run E F A) := ∃ e, m.2 = .raised e
theorem releaseFailure (v : Saved E F A) :
    raises (release v) ↔ ∃ e, v = .error (.inl e) := by
  cases v with
  | ok => simp [release,pureRun,raises]
  | error x => cases x <;> simp [release,raises]

-- map with a possibly failing callback acts on ordinary successes.
def mapCall (x : Except D A) (f : A → Run E F B) : Run E F (Except D B) :=
  match x with
  | .error d => pureRun (.error d)
  | .ok a => next (f a) (fun b => pureRun (.ok b))

theorem callbackFailure (x : Except D A) (f : A → Run E F B) :
    raises (mapCall x f) ↔ ∃ a, x = .ok a ∧ raises (f a) := by
  cases x with
  | error => simp [mapCall,raises,pureRun]
  | ok a => cases h : f a with
    | mk t out => cases out <;> simp [mapCall,h,next,pureRun,raises]

theorem skipped (d : D) (f : A → Run E F B) :
    capture (mapCall (.error d) f) = pureRun (.ok (.error d)) := rfl

theorem returnedError (tr : List Nat) (d : D) :
    capture (E:=E) (F:=F) (tr, .ret (.error d : Except D A)) =
      (tr,.ret (.ok (.error d))) := rfl

theorem raisedError (tr : List Nat) (e : E) :
    capture (F:=F) (A:=Except D A) (tr,.raised e) =
      (tr,.ret (.error (.inl e))) := rfl

-- Distinct domain and transport outcomes cannot be flattened by forgetting origin.
def forget (r : Except D (Except D A)) : Except D A := r.bind id
theorem collision (e : D) :
    let x : Except D (Except D A) := .error e
    let y : Except D (Except D A) := .ok (.error e)
    x ≠ y ∧ forget x = forget y := by exact ⟨by simp, rfl⟩

#guard match capture (([1,2],.raised 7) : Run Nat Nat Nat) with
  | ([1,2],.ret (.error (.inl 7))) => true | _ => false
#guard match capture (([1,2],.fault 7) : Run Nat Nat Nat) with
  | ([1,2],.fault 7) => true | _ => false
#guard match capture (([1,2],.diverged) : Run Nat Nat Nat) with
  | ([1,2],.diverged) => true | _ => false
#guard match capture (mapCall (.ok 3 : Except String Nat) (fun x => ([x],.raised 5) : Nat → Run Nat Nat Nat)) with
  | ([3],.ret (.error (.inl 5))) => true | _ => false
end Bridge
