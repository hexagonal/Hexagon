import Matching.Execution.Machine

namespace Ordered
variable {V S E R : Type}

-- An independent trace specification. Keep every external event and
-- exactly the first demand for each key, in its original position.
def firsts (seen : List Key) : List (Event E) → List (Event E)
  | [] => []
  | .effect e :: es => .effect e :: firsts seen es
  | .force k :: es =>
    if k ∈ seen then firsts seen es else .force k :: firsts (k::seen) es

def once (seen : List Key) (r : Report S E R) : Report S E R :=
  {r with events := firsts seen r.events}

def keys (c : Cache V) := c.map Prod.fst

theorem absent (k : Key) (c : Cache V) : get k c = none ↔ k ∉ keys c := by
  induction c with
  | nil => simp [keys,get]
  | cons a c ih =>
    rcases a with ⟨j,v⟩
    by_cases h : k = j <;> simp [get,keys,h] at *
    exact ih

theorem firstEffects (seen : List Key) (es : List E) (tail : List (Event E)) :
    firsts seen (es.map Event.effect ++ tail) =
    es.map Event.effect ++ firsts seen tail := by
  induction es with
  | nil => rfl
  | cons _ _ ih => simp [firsts,ih]

theorem onceEmit (seen : List Key) (es : List E) (r : Report S E R) :
    once seen (emit es r) = emit es (once seen r) := by
  simp [once,emit,firstEffects]

theorem onceHit {k : Key} {seen : List Key} (h : k ∈ seen) (r : Report S E R) :
    once seen (tag k r) = once seen r := by simp [once,tag,firsts,h]

theorem onceMiss {k : Key} {seen : List Key} (h : k ∉ seen) (r : Report S E R) :
    once seen (tag k r) = tag k (once (k::seen) r) := by simp [once,tag,firsts,h]

theorem simulation (w : World V) (p : Plan V S E R) (c : Cache V)
    (hp : Valid w p) (hc : Sound w c) :
    cached w p c = once (keys c) (direct w p) := by
  induction p generalizing c with
  | stop => rfl
  | log es p ih =>
    simp only [cached, direct, onceEmit, ih c hp hc]
  | ask k x s next ih =>
    obtain ⟨pos, branches⟩ := hp
    cases f : get k c with
    | some y =>
      have mem : k ∈ keys c := by
        apply Decidable.byContradiction
        intro hn
        have no := (absent k c).mpr hn
        rw [f] at no
        contradiction
      have eq := hit hc pos f
      simp only [cached,f,direct,eq,onceHit mem]
      exact ih y c (branches y eq) hc
    | none =>
      have fresh := (absent k c).mp f
      cases eq : w.view k.id x with
      | done y =>
        simp only [cached,f,direct,eq,onceMiss fresh]
        exact congrArg (tag k) (ih y _ (branches y eq) (install hc pos eq))
      | fault i => simp only [cached,f,direct,eq,onceMiss fresh]; rfl
      | diverges => simp only [cached,f,direct,eq,onceMiss fresh]; rfl

def external : List (Event E) → List E
  | [] => []
  | .effect e :: es => e :: external es
  | .force _ :: es => external es

def calls : List (Event E) → List Key
  | [] => []
  | .effect _ :: es => calls es
  | .force k :: es => k :: calls es

theorem firstExternal (seen : List Key) (es : List (Event E)) :
    external (firsts seen es) = external es := by
  induction es generalizing seen with
  | nil => rfl
  | cons e es ih =>
    cases e with
    | effect => simp [firsts,external,ih]
    | force k => by_cases h : k ∈ seen <;> simp [firsts,external,h,ih]

theorem firstMem (k : Key) (seen : List Key) (es : List (Event E)) :
    k ∈ calls (firsts seen es) ↔ k ∉ seen ∧ k ∈ calls es := by
  induction es generalizing seen with
  | nil => simp [calls,firsts]
  | cons e es ih =>
    cases e with
    | effect => simp [firsts,calls,ih]
    | force j =>
      by_cases eq : k = j
      · subst j
        by_cases h : k ∈ seen <;> simp [firsts,h,calls,ih]
      · by_cases h : j ∈ seen <;> simp [eq,firsts,h,calls,ih]

theorem unique (seen : List Key) (es : List (Event E)) :
    (calls (firsts seen es)).Nodup := by
  induction es generalizing seen with
  | nil => simp [calls,firsts]
  | cons e es ih =>
    cases e with
    | effect => exact ih seen
    | force k =>
      by_cases h : k ∈ seen <;> simp [firsts,calls,h,ih,firstMem]

-- Standard observations in production.
def observe (r : Report S E R) : Action S E R :=
  ⟨external r.events, r.state, r.result⟩

theorem onceObserve (seen : List Key) (r : Report S E R) :
    observe (once seen r) = observe r := by simp [observe,once,firstExternal]

end Ordered
