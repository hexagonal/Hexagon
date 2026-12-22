import Foundations.Defaults.Consequences
namespace Param.Local

-- One monomorphic local cell. The body sees an immutable snapshot at
-- each read. No reference to the cell can escape. Pairs allow several
-- values in the store. An error carries the most recent committed store.
abbrev Action (S : Type) := S → Run (S × Option Error)

def restore (s : S) (k : X → Run (S × Option Error)) : Run X → Run (S × Option Error)
  | .ret x => k x
  | .fail e => .ret (s,some e)
  | .more => .more
  | .emit e n => .emit e (restore s k n)

def thenDo (k : Action S) (x : S × Option Error) : Run (S × Option Error) :=
  match x.2 with
  | none => k x.1
  | some _ => .ret x

def rescue (kind : Kind) (decl : Nat) (k : Action S) (x : S × Option Error) :=
  match x.2 with
  | some e => if e.kind == kind && e.decl == decl then k x.1 else .ret x
  | none => .ret x

def stateRel (R : S → T → Prop) (x : S × Option Error) (y : T × Option Error) :=
  R x.1 y.1 ∧ x.2 = y.2
def acts (R : S → T → Prop) (f : Action S) (g : Action T) :=
  ∀ x y, R x y → Sim .exact (stateRel R) (f x) (g y)

theorem restored {R : S → T → Prop} {P : X → Y → Prop}
    {x : Run X} {y : Run Y} {a : S} {b : T}
    (st : R a b) (h : Sim .exact P x y)
    {f : X → Run (S × Option Error)} {g : Y → Run (T × Option Error)}
    (k : ∀ i j, P i j → Sim .exact (stateRel R) (f i) (g j)) :
    Sim .exact (stateRel R) (restore a f x) (restore b g y) := by
  induction h with
  | ret p => exact k _ _ p
  | fail => exact .ret ⟨st,rfl⟩
  | more => exact .more
  | emit _ ih => exact .emit ih
  | extend e => contradiction

theorem next {R : S → T → Prop} {f : Action S} {g : Action T} (k : acts R f g)
    (x y) (p : stateRel R x y) :
    Sim .exact (stateRel R) (thenDo f x) (thenDo g y) := by
  unfold thenDo
  rw [p.2]
  split
  · exact k _ _ p.1
  · exact .ret p

inductive Cmd (s : Ty) (Γ : List Ty)
  | skip
  | set (e : Tm (s :: Γ) s)
  | run (e : Tm (s :: Γ) .unit)
  | chain (x y : Cmd s Γ)
  | recover (k : Kind) (id : Nat) (x y : Cmd s Γ)
  | loop (cond : Tm (s :: Γ) .bool) (body : Cmd s Γ)

def step (test : S → Run Bool) (body go : Action S) : Action S :=
  fun s => restore s (fun b => if b then seqR (body s) (thenDo go) else .ret (s,none)) (test s)

def exec (dev : Bool) (n : Nat) (ρ : Env A Γ) : Cmd s Γ → Action (Val A s)
  | .skip => fun x => .ret (x,none)
  | .set e => fun x => restore x (fun v => .ret (v,none)) (eval dev n (push ρ x) e)
  | .run e => fun x => restore x (fun _ => .ret (x,none)) (eval dev n (push ρ x) e)
  | .chain x y => fun st => seqR (exec dev n ρ x st) (thenDo (exec dev n ρ y))
  | .recover k i x y => fun st => seqR (exec dev n ρ x st) (rescue k i (exec dev n ρ y))
  | .loop c b => unroll (step (fun x => eval dev n (push ρ x) c) (exec dev n ρ b)) n

theorem loops {R : S → T → Prop} {f : Action S} {g : Action T}
    {t : S → Run Bool} {u : T → Run Bool} (n : Nat)
    (c : ∀ x y, R x y → Sim .exact Eq (t x) (u y)) (b : acts R f g) :
    acts R (unroll (step t f) n) (unroll (step u g) n) := by
  induction n with
  | zero => exact fun _ _ _ => .more
  | succ n ih =>
    intro x y p
    simp only [unroll, step]
    apply restored p (c _ _ p)
    intro i j h
    subst j
    split
    · exact seqSim (b _ _ p) (next ih)
    · exact .ret ⟨p,rfl⟩

theorem uniform (c : Cmd s Γ) (dev : Bool) (n : Nat)
    {R : A → B → Prop} {ρ : Env A Γ} {σ : Env B Γ} (env : EnvRel .exact R ρ σ) :
    acts (Rel .exact R s) (exec dev n ρ c) (exec dev n σ c) := by
  induction c with
  | skip => exact fun _ _ p => .ret ⟨p,rfl⟩
  | set e =>
    intro x y p
    exact restored p (fundamental e dev (.inl rfl) (extend env p)) fun _ _ h => .ret ⟨h,rfl⟩
  | run e =>
    intro x y p
    exact restored p (fundamental e dev (.inl rfl) (extend env p)) fun _ _ _ => .ret ⟨p,rfl⟩
  | chain _ _ l r =>
    exact fun _ _ p => seqSim (l _ _ p) (next r)
  | recover k i _ _ l r =>
    intro x y p
    simp only [exec]
    apply seqSim (l _ _ p)
    intro a b h
    unfold rescue
    rw [h.2]
    split
    · split
      · exact r _ _ h.1
      · exact .ret h
    · exact .ret h
  | loop cond _ ih =>
    apply loops _ _ ih
    intro _ _ h
    exact fundamental cond dev (.inl rfl) (extend env h)

def finish (x : S × Option Error) : Run S :=
  match x.2 with
  | some e => .fail e
  | none => .ret x.1

def localEmpty (c : Cmd (.opt .hole) []) (dev : Bool) (n : Nat) (A : Type) : Run (Option A) :=
  seqR (exec dev n (nilEnv A) c none) finish

theorem empty (c : Cmd (.opt .hole) []) (dev : Bool) (n : Nat) (A B : Type) :
    SameEmpty (localEmpty c dev n A) (localEmpty c dev n B) := by
  have h := uniform c dev n (R := @never A B) (ρ := nilEnv A) (σ := nilEnv B)
    (fun {_} i => nomatch i)
  apply onlyEmpty
  apply seqSim (h _ _ Observe.OptRel.none)
  intro x y p
  unfold finish
  rw [p.2]
  split
  · exact .fail
  · exact .ret p.1

-- Assignment raises before committing. Prior writes survive a catch.
def recovery : Cmd .bool [] :=
  .recover .fault 8
    (.chain (.set (.bool true)) (.set (.raise .fault 8 (.text "error")))) .skip
example : exec false 1 (nilEnv Unit) recovery false = .ret (true,none) := rfl
end Param.Local
