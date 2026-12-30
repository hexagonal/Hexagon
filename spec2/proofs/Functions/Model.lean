import Std
namespace CallStudy
namespace Strict

-- A production observation after fixing all inputs and evidence.
-- E records the complete observable fault, including declaration and payload.
inductive Out (E A : Type) where
  | ok (a : A)
  | fault (e : E)
  | loop
  deriving DecidableEq, Repr
open Out
variable {A B C D E X : Type}
abbrev Arr (E A B : Type) := A → Out E B

def seq (m : Out E A) (k : Arr E A B) : Out E B :=
  match m with
  | ok a => k a
  | fault e => fault e
  | loop => loop

def map (f : A → B) (m : Out E A) : Out E B := seq m (fun a => ok (f a))
def thenDo (f : Arr E A B) (g : Arr E B C) : Arr E A C := fun a => seq (f a) g
def normal (m : Out E A) := ∃ a, m = ok a
def total (f : Arr E A B) := ∀ a, normal (f a)
def lift (f : A → B) : Arr E A B := fun a => ok (f a)
def discard (m : Out E A) : Out E Unit := map (fun _ => ()) m
def both (m : Out E A) (n : Out E B) : Out E (A × B) :=
  seq m fun a => seq n fun b => ok (a,b)
def swapped (m : Out E A) (n : Out E B) : Out E (A × B) :=
  seq n fun b => seq m fun a => ok (a,b)
def app (f : Out E (Arr E A B)) (a : Out E A) : Out E B :=
  seq f fun g => seq a g

theorem bind_id (m : Out E A) : seq m ok = m := by cases m <;> rfl
theorem assoc (f : Arr E A B) (g : Arr E B C) (h : Arr E C D) :
    thenDo (thenDo f g) h = thenDo f (thenDo g h) := by
  funext a
  simp only [thenDo]
  cases f a <;> rfl
theorem identities (f : Arr E A B) : thenDo ok f = f ∧ thenDo f ok = f :=
  ⟨rfl,funext fun x => bind_id (f x)⟩
theorem discard_iff (m : Out E A) : discard m = ok () ↔ normal m := by
  cases m <;> simp [discard, map, seq, normal]
theorem total_iff (f : Arr E A B) : total f ↔ ∃ g : A → B, f = lift g := by
  constructor
  · intro h
    unfold total normal at h
    exact ⟨fun x => (h x).choose,funext fun x => (h x).choose_spec⟩
  · rintro ⟨g,rfl⟩ a
    exact ⟨_,rfl⟩
theorem lift_faithful (f g : A → B) : lift (E := E) f = lift g ↔ f = g := by
  refine ⟨fun h => funext fun a => ?_, congrArg lift⟩
  exact Out.ok.inj (congrFun h a)
theorem lift_comp (f : A → B) (g : B → C) :
    thenDo (lift (E := E) f) (lift g) = lift (g ∘ f) := rfl

-- Commuting with every independent call tests for normal return.
-- Only two tests are necessary when at least one fault is available.
theorem exchange (m : Out E A) (n : Out E B) :
    both m n = swapped m n ↔ normal m ∨ normal n ∨ discard m = discard n := by
  cases m <;> cases n <;> simp [normal,both,swapped,discard,map,seq]
theorem central (e : E) (m : Out E A) :
    (∀ n : Out E Unit, both m n = swapped m n) ↔ normal m := by
  constructor
  · intro h
    cases m with
    | ok a => exact ⟨a,rfl⟩
    | loop => have bad := h (fault e); contradiction
    | fault _ => have bad := h loop; contradiction
  · intro h n
    exact (exchange m n).mpr (.inl h)
theorem diagonal (m : Out E A) : both m m = map (fun x => (x,x)) m := by
  cases m <;> rfl
theorem beta (b : Arr E A B) (x : Out E A) :
    app (ok b) x = seq x b := rfl
theorem eta (m : Out E (Arr E A B)) :
    ok (fun a => app m (ok a)) = m ↔ normal m := by
  cases m <;> simp [normal,app,seq]
theorem keep_let (m : Out E (Arr E A B)) :
    seq m (fun g => ok (fun a => g a)) = m := bind_id m
theorem continuation (m n : Out E A) :
    m = n ↔ ∀ k : Arr E A A, seq m k = seq n k := by
  constructor
  · rintro rfl k; rfl
  · intro h; simpa only [bind_id] using h ok

-- There is no terminal object in the category of these arrows.
theorem no_terminal (e : E) (T : Type) :
    ∃ f g : Arr E Unit T, f ≠ g := by
  refine ⟨fun _ => fault e,fun _ => loop,?_⟩
  intro h
  have bad := congrFun h ()
  contradiction
end Strict
end CallStudy
