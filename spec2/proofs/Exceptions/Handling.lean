import Exceptions.Bridge
import Sums.Absence
namespace Handling
open Bridge Absence
variable {A B E F : Type}

def readCall (m : Run E F A) : Run E F (Option A) :=
  (m.1, match m.2 with
    | .ret a => .ret (some a)
    | .raised _ => .ret none
    | .fault f => .fault f
    | .diverged => .diverged)

theorem classify (m : Run E F A) :
    (readCall m).1 = m.1 ∧
    (∀ a, (readCall m).2 = .ret (some a) ↔ m.2 = .ret a) ∧
    ((readCall m).2 = .ret none ↔ raises m) ∧
    (∀ f, (readCall m).2 = .fault f ↔ m.2 = .fault f) ∧
    ((readCall m).2 = .diverged ↔ m.2 = .diverged) ∧ ¬ raises (readCall m) := by
  rcases m with ⟨t,x⟩
  cases x <;> simp [readCall,raises]

theorem viaResult (m : Run E F A) :
    readCall m = next (capture m) (fun r => pureRun r.toOption) := by
  rcases m with ⟨t,x⟩
  cases x <;> simp [readCall,capture,next,pureRun,Except.toOption]

theorem scope (prep : Run E F A) (invoke : A → Run E F B) :
    next prep (fun a => readCall (invoke a)) = readCall (next prep invoke) ↔
    ¬ raises prep := by
  rcases prep with ⟨t,x⟩
  cases x <;> simp [next,readCall,raises]

-- For a fixed trace, capture as Option has exactly one source of ambiguity.
theorem loss (x y : Exit E F A) (t : List Nat) :
    readCall (t,x) = readCall (t,y) ↔
      x = y ∨ (raises (t,x) ∧ raises (t,y)) := by
  cases x <;> cases y <;> simp [readCall,raises]

def mapOpt (x : Option A) (k : A → Run E F B) : Run E F (Option B) :=
  match x with
  | none => pureRun none
  | some a => next (k a) (fun b => pureRun (some b))

def bindOpt (x : Option A) (k : A → Run E F (Option B)) : Run E F (Option B) :=
  match x with
  | none => pureRun none
  | some a => k a

def liftRun (m : Run E F A) (f : A → B) := next m (fun a => pureRun (f a))

theorem explicitFlatten (x : Option A) (k : A → Run E F (Option B)) :
    liftRun (mapOpt x k) Option.join = bindOpt x k := by
  cases x with
  | none => rfl
  | some a =>
    cases h : k a with
    | mk t o => cases o <;> simp [liftRun,mapOpt,bindOpt,h,next,pureRun]

theorem placement (x : Option A) (k : A → Run E F B) :
    readCall (mapOpt x k) = liftRun (mapOpt x (fun a => readCall (k a))) swap := by
  cases x with
  | none => rfl
  | some a =>
    cases h : k a with
    | mk t o => cases o <;> simp [readCall,liftRun,mapOpt,h,next,pureRun,swap]

theorem joined (x : Option A) (k : A → Run E F B) :
    liftRun (readCall (mapOpt x k)) Option.join =
      bindOpt x (fun a => readCall (k a)) := by
  rw [placement, ← explicitFlatten]
  generalize mapOpt _ _ = m
  rcases m with ⟨t,o⟩
  cases o <;> simp [liftRun,next,pureRun,forgetSwap]

-- Builder is a pure thunk body. It may return a fault as data, fault
-- during construction, or diverge. There is no effect on the present path.
inductive Builder (E F : Type)
  | value (v : Thrown E F)
  | fails (f : F)
  | loops

def save (x : Option A) (b : Builder E F) : Run E F (Saved E F A) :=
  match x, b with
  | some a, _ => pureRun (.ok a)
  | none, .value v => pureRun (.error v)
  | none, .fails f => ([],.fault f)
  | none, .loops => ([],.diverged)

def demand (x : Option A) (b : Builder E F) : Run E F A :=
  match x, b with
  | some a, _ => pureRun a
  | none, .value (.inl e) => ([],.raised e)
  | none, .value (.inr f) => ([],.fault f)
  | none, .fails f => ([],.fault f)
  | none, .loops => ([],.diverged)

theorem demandViaResult (x : Option A) (b : Builder E F) :
    demand x b = next (save x b) release := by
  rcases b with (_ | _) | _ | _ <;> cases x <;> rfl

theorem savedRoundTrip (x : Option A) (b : Builder E F) :
    liftRun (save x b) Except.toOption = pureRun x ↔
      x ≠ none ∨ ∃ v, b = .value v := by
  cases b <;> cases x <;> simp [liftRun,save,next,pureRun,Except.toOption]

theorem demandedRoundTrip (x : Option A) (b : Builder E F) :
    readCall (demand x b) = pureRun x ↔
      x ≠ none ∨ ∃ e, b = .value (.inl e) := by
  rcases b with (_ | _) | _ | _ <;> cases x <;> simp [demand,readCall,pureRun]

-- Discarding the reason and supplying a new one restores the call
-- precisely if every raised reason on that run agrees with the replacement.
theorem rebuild (m : Run E F A) (e : E) :
    next (readCall m) (fun x => demand x (.value (.inl e))) = m ↔
      ∀ d, m.2 = .raised d → d = e := by
  rcases m with ⟨t,o⟩
  cases o <;> simp [next,readCall,demand,pureRun,eq_comm]

theorem resultAsData (t : List Nat) (e : Thrown E F) :
    readCall ((t, .ret (.error e)) : Run E F (Saved E F A)) =
      (t, .ret (some (.error e))) := rfl

end Handling
