import Functions.Model
namespace CallStudy
namespace Strict
open Out
variable {E A B C D X Y : Type}

-- The environment is a value. The body is a computation.
def transpose (f : Arr E (X × A) B) (x : X) : Arr E A B :=
  fun a => f (x,a)
def eval : Arr E (Arr E A B × A) B := fun (g,a) => g a
def invoke (g : X → Arr E A B) : Arr E (X × A) B :=
  fun (x,a) => eval (g x,a)

theorem beta_exp (f : Arr E (X × A) B) : invoke (transpose f) = f := rfl
theorem eta_exp (g : X → Arr E A B) : transpose (invoke g) = g := rfl
theorem unique_exp (f : Arr E (X × A) B) (g : X → Arr E A B) :
    invoke g = f ↔ g = transpose f :=
  ⟨fun h => congrArg transpose h,fun h => congrArg invoke h⟩
theorem environment (u : Y → X) (f : Arr E (X × A) B) :
    transpose (fun (y,a) => f (u y,a)) = transpose f ∘ u := rfl
theorem post (f : Arr E (X × A) B) (k : Arr E B C) :
    transpose (thenDo f k) = fun x => thenDo (transpose f x) k := rfl

-- An ordinary curried Hexagon arrow has an extra outcome at its first call.
def stage (f : Arr E (X × A) B) : Arr E X (Arr E A B) := lift (transpose f)
def flatten (g : Arr E X (Arr E A B)) : Arr E (X × A) B :=
  fun (x,a) => seq (g x) fun k => k a
theorem flat_stage (f : Arr E (X × A) B) : flatten (stage f) = f := rfl
theorem stage_flat (g : Arr E X (Arr E A B)) :
    stage (flatten g) = g ↔ total g := by
  constructor
  · intro h; rw [← h]; exact fun _ => ⟨_,rfl⟩
  · intro h; obtain ⟨f,rfl⟩ := (total_iff g).mp h; rfl
theorem only_total (g : Arr E X (Arr E A B)) (f : Arr E (X × A) B) :
    g = stage f ↔ total g ∧ flatten g = f := by
  constructor
  · rintro rfl; exact ⟨fun _ => ⟨_,rfl⟩,rfl⟩
  · rintro ⟨t,rfl⟩; exact ((stage_flat g).mpr t).symm
theorem stable_stage (g : Arr E X (Arr E A B)) :
    stage (flatten (stage (flatten g))) = stage (flatten g) := rfl

-- Supply a computed environment and argument to one fixed body.
def runPair (f : Arr E (X × A) B) (x : Out E X) (a : Out E A) :=
  seq (both x a) f
def runStages (g : Arr E X (Arr E A B)) (x : Out E X) (a : Out E A) :=
  app (seq x g) a
theorem delaySafe (f : Arr E (X × A) B) (x : Out E X) (a : Out E A) :
    runStages (stage f) x a = runPair f x a := by
  cases x <;> cases a <;> rfl
theorem delayCriterion (g : Arr E X (Arr E A B)) (x : X) (a : Out E A) :
    runStages g (ok x) a = runPair (flatten g) (ok x) a ↔
      normal (g x) ∨ normal a ∨ discard (g x) = discard a := by
  simp only [runStages,runPair,both,app,flatten,seq]
  cases hx : g x <;> cases a <;> simp [hx,normal,discard,map,seq]
theorem arbitraryArguments (e : E) (g : Arr E X (Arr E A B)) :
    (∀ x a, runStages g x a = runPair (flatten g) x a) ↔ total g := by
  constructor
  · intro h x
    apply (central e (g x)).mp
    intro n
    apply (exchange _ _).mpr
    cases n with
    | ok _ => exact .inr (.inl ⟨(),rfl⟩)
    | fault f => simpa [normal,discard,map,seq] using
        (delayCriterion g x (fault f)).mp (h (ok x) (fault f))
    | loop => simpa [normal,discard,map,seq] using
        (delayCriterion g x loop).mp (h (ok x) loop)
  · intro ht x a
    exact ((stage_flat g).mpr ht) ▸ delaySafe (flatten g) x a

-- No object of ordinary arrows represents all computations out of X × Empty.
-- Already at X = Unit the two sides cannot be in bijection.
theorem empty_input (f g : Arr E (X × Empty) B) : f = g :=
  funext fun p => nomatch p.2
theorem no_object (e : E) (T : Type)
    (applyT : Arr E Unit T → Arr E (Unit × Empty) B) :
    ¬ Function.Injective applyT := by
  obtain ⟨f,g,h⟩ := no_terminal e T
  exact fun hinj => h (hinj (empty_input _ _))

-- Flattening loses exactly the outcome observable after the first application.
def probe (g : Arr E X (Arr E A B)) : Arr E X Unit := fun x => discard (g x)
theorem ext_stages (g h : Arr E X (Arr E A B)) :
    g = h ↔ probe g = probe h ∧ flatten g = flatten h := by
  constructor
  · rintro rfl; exact ⟨rfl,rfl⟩
  · rintro ⟨p,q⟩
    funext x
    have hp := congrFun p x
    have hq := fun a => congrFun q (x,a)
    simp only [probe,flatten] at hp hq
    cases hg : g x <;> cases hh : h x <;> simp [hg,hh,discard,map,seq] at hp hq ⊢
    · exact funext hq
    · exact hp
theorem collision (e : E) :
    ∃ g h : Arr E Unit (Arr E Unit Unit),
      flatten g = flatten h ∧ probe g ≠ probe h := by
  refine ⟨fun _ => fault e, fun _ => ok (fun _ => fault e),rfl,?_⟩
  intro w
  have bad := congrFun w ()
  contradiction
end Strict
end CallStudy
