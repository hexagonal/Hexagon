/- Can a well-typed pattern bind a name from both channels
and wrongly license a bare rethrow? Here patterns have names, aliases, nested
payloads and views at any depth. Views are arbitrary functions. -/
namespace Binders

inductive Kind | expected | fault deriving DecidableEq
inductive Val
  | plain (n : Nat)
  | pair (a b : Val)
  | foreign (raw : Val)
  | exn (k : Kind) (id : Nat) (payload : Val)
  deriving DecidableEq

def isFault : Val → Bool
  | .exn .fault _ _ => true
  | _ => false

inductive Pat
  | any
  | var (x : Nat)
  | faults
  | foreign (p : Pat)
  | named (k : Kind) (id : Nat) (p : Pat)
  | pair (p q : Pat)
  | alias (p : Pat) (x : Nat)
  | view (f : Val → Val) (p : Pat)
  | alt (p q : Pat)

abbrev Env := List (Nat × Val)

-- raised = true only at the outside of a catch arm. Aliases and alternatives
-- pass it on. Payloads and view results are ordinary data.
def run (raised : Bool) (v : Val) : Pat → Option Env
  | .any => if raised && isFault v then none else some []
  | .var x => if raised && isFault v then none else some [(x, v)]
  | .faults => if isFault v then some [] else none
  | .foreign p => match v with
    | .foreign r => run false r p
    | _ => none
  | .named k i p => match v with
    | .exn k' i' w => if k = k' ∧ i = i' then run false w p else none
    | _ => none
  | .pair p q => match v with
    | .pair a b => (run false a p).bind fun s => (run false b q).map (s ++ ·)
    | _ => none
  | .alias p x => (run raised v p).map ((x, v) :: ·)
  | .view f p => if raised && isFault v then none else run false (f v) p
  | .alt p q => (run raised v p).orElse fun _ => run raised v q

-- The pattern itself shows that the value it matches is a fault.
def shows : Pat → Bool
  | .faults | .named .fault _ _ => true
  | .alias p _ => shows p
  | .alt p q => shows p && shows q
  | _ => false

-- Every place that binds x shows a fault at that very place.
def licensed (x : Nat) : Pat → Bool
  | .any | .faults => true
  | .var y => y != x
  | .foreign p | .named _ _ p | .view _ p => licensed x p
  | .alias p y => (y != x || shows p) && licensed x p
  | .pair p q | .alt p q => licensed x p && licensed x q

theorem showsFault (p : Pat) : ∀ {raised v s}, run raised v p = some s → shows p → isFault v := by
  induction p with
  | faults => intro r v s h _; by_cases f : isFault v <;> simp_all [run]
  | named k i p ih =>
    intro r v s h c
    cases k with
    | expected => simp [shows] at c
    | fault =>
      cases v with
      | exn k' i' w =>
        cases k' <;> simp [run] at h
        rfl
      | _ => simp [run] at h
  | alias p x ih =>
    intro r v s h c
    simp only [run, Option.map_eq_some_iff] at h
    obtain ⟨t, ht, _⟩ := h
    exact ih ht c
  | alt p q ih ik =>
    intro r v s h c
    simp only [shows, Bool.and_eq_true] at c
    cases hp : run r v p with
    | some t => exact ih hp c.1
    | none => rw [run, hp] at h; exact ik h c.2
  | _ => intro r v s _ c; simp [shows] at c

-- A licensed name always holds a fault, at any depth and through any view.
theorem licenceSound (x : Nat) (p : Pat) : ∀ {raised v s w},
    run raised v p = some s → licensed x p → (x, w) ∈ s → isFault w := by
  induction p with
  | any => intro r v s w h _ m; simp only [run] at h; split at h <;> simp_all
  | var y =>
    intro r v s w h c m
    simp only [run] at h
    split at h
    · simp at h
    · simp at h; subst h; simp at m; simp [licensed, m.1] at c
  | faults => intro r v s w h _ m; simp only [run] at h; split at h <;> simp_all
  | foreign p ih =>
    intro r v s w h c m
    cases v with
    | foreign z => exact ih h c m
    | _ => simp [run] at h
  | named k i p ih =>
    intro r v s w h c m
    cases v with
    | exn k' i' z =>
      simp only [run] at h
      split at h
      · exact ih h c m
      · simp at h
    | _ => simp [run] at h
  | pair p q ih ik =>
    intro r v s w h c m
    simp only [licensed, Bool.and_eq_true] at c
    cases v with
    | pair a b =>
      simp only [run, Option.bind_eq_some_iff, Option.map_eq_some_iff] at h
      obtain ⟨t, ht, u, hu, e⟩ := h
      subst e
      rcases List.mem_append.mp m with m | m
      · exact ih ht c.1 m
      · exact ik hu c.2 m
    | _ => simp [run] at h
  | alias p y ih =>
    intro r v s w h c m
    simp only [licensed, Bool.and_eq_true, Bool.or_eq_true] at c
    simp only [run, Option.map_eq_some_iff] at h
    obtain ⟨t, ht, e⟩ := h
    subst e
    rcases List.mem_cons.mp m with m | m
    · cases m
      rcases c.1 with d | d
      · simp at d
      · exact showsFault p ht d
    · exact ih ht c.2 m
  | view f p ih =>
    intro r v s w h c m
    simp only [run] at h
    split at h
    · simp at h
    · exact ih h c m
  | alt p q ih ik =>
    intro r v s w h c m
    simp only [licensed, Bool.and_eq_true] at c
    cases hp : run r v p with
    | some t => rw [run, hp] at h; cases h; exact ih hp c.1 m
    | none => rw [run, hp] at h; exact ik h c.2 m

-- The outer alternatives that name a fault or say `fault`.
def asks : Pat → Bool
  | .faults | .named .fault _ _ => true
  | .alias p _ => asks p
  | .alt p q => asks p || asks q
  | _ => false

-- A raised fault is never taken unless the arm asks. No view can ask.
theorem gate (p : Pat) : ∀ {v s}, isFault v → run true v p = some s → asks p := by
  induction p with
  | alias p x ih =>
    intro v s f h
    simp only [run, Option.map_eq_some_iff] at h
    obtain ⟨t, ht, _⟩ := h
    exact ih f ht
  | alt p q ih ik =>
    intro v s f h
    simp only [asks, Bool.or_eq_true]
    cases hp : run true v p with
    | some t => exact Or.inl (ih f hp)
    | none => rw [run, hp] at h; exact Or.inr (ik f h)
  | named k i p ih =>
    intro v s f h
    cases k with
    | fault => rfl
    | expected =>
      cases v with
      | exn k' i' w => cases k' <;> simp [run, isFault] at h f
      | _ => simp [isFault] at f
  | foreign p ih => intro v s f h; cases v <;> simp [run, isFault] at h f
  | pair p q ih ik => intro v s f h; cases v <;> simp [run, isFault] at h f
  | faults => intros; rfl
  | _ => intro v s f h; simp [run, f] at h

-- (fault _ as e) | e          : no licence
#guard !licensed 0 (.alt (.alias .faults 0) (.var 0))
-- Wrapped(e) | fault e        : no licence, the payload e shows nothing
#guard !licensed 0 (.alt (.named .expected 1 (.var 0)) (.alias .faults 0))
-- (Offline | fault _) as e    : no licence
#guard !licensed 0 (.alias (.alt (.named .expected 1 .any) .faults) 0)
-- (Wrapped(fault inner)) as e : inner has a licence, e has none
#guard licensed 1 (.alias (.named .expected 1 (.alias .faults 1)) 0)
#guard !licensed 0 (.alias (.named .expected 1 (.alias .faults 1)) 0)
-- (fault e)cause at the outside of a catch: a raised fault never reaches the view
#guard run true (.exn .fault 3 (.plain 0)) (.view id (.alias .faults 0)) == none
#guard run false (.exn .fault 3 (.plain 0)) (.view id (.alias .faults 0)) ==
  some [(0, .exn .fault 3 (.plain 0))]
end Binders
